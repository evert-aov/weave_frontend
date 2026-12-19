use serde::Serialize;
use std::collections::{HashMap, VecDeque};
use std::ffi::{c_char, c_double, c_int, c_uchar, c_uint, c_void, CStr, CString};
use std::path::PathBuf;
use std::ptr;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use tauri::http::{header, Request, Response, StatusCode};
use tauri::{AppHandle, Manager, State, UriSchemeContext};

const MAX_CACHED_PAGES: usize = 12;
const CAIRO_FORMAT_RGB24: c_int = 1;
const CAIRO_STATUS_SUCCESS: c_int = 0;

static NEXT_DOC_ID: AtomicU64 = AtomicU64::new(1);

// --- FFI mínimo hacia poppler-glib + glib + cairo (sin crates externos) ---
#[repr(C)]
struct PopplerDocument {
    _private: [u8; 0],
}
#[repr(C)]
struct PopplerPage {
    _private: [u8; 0],
}
#[repr(C)]
struct CairoSurface {
    _private: [u8; 0],
}
#[repr(C)]
struct CairoT {
    _private: [u8; 0],
}
#[repr(C)]
struct GError {
    domain: u32,
    code: c_int,
    message: *mut c_char,
}

type CairoWriteFunc =
    extern "C" fn(closure: *mut c_void, data: *const c_uchar, length: c_uint) -> c_int;

extern "C" {
    fn g_filename_to_uri(
        filename: *const c_char,
        hostname: *const c_char,
        error: *mut *mut GError,
    ) -> *mut c_char;
    fn g_free(mem: *mut c_void);
    fn g_error_free(error: *mut GError);
    fn g_object_unref(object: *mut c_void);

    fn poppler_document_new_from_file(
        uri: *const c_char,
        password: *const c_char,
        error: *mut *mut GError,
    ) -> *mut PopplerDocument;
    fn poppler_document_get_n_pages(document: *mut PopplerDocument) -> c_int;
    fn poppler_document_get_page(document: *mut PopplerDocument, index: c_int) -> *mut PopplerPage;
    fn poppler_page_get_size(
        page: *mut PopplerPage,
        width: *mut c_double,
        height: *mut c_double,
    );
    fn poppler_page_render(page: *mut PopplerPage, cairo: *mut CairoT);

    fn cairo_image_surface_create(format: c_int, width: c_int, height: c_int) -> *mut CairoSurface;
    fn cairo_create(target: *mut CairoSurface) -> *mut CairoT;
    fn cairo_set_source_rgb(cr: *mut CairoT, red: c_double, green: c_double, blue: c_double);
    fn cairo_paint(cr: *mut CairoT);
    fn cairo_scale(cr: *mut CairoT, sx: c_double, sy: c_double);
    fn cairo_destroy(cr: *mut CairoT);
    fn cairo_surface_destroy(surface: *mut CairoSurface);
    fn cairo_surface_write_to_png_stream(
        surface: *mut CairoSurface,
        write_func: CairoWriteFunc,
        closure: *mut c_void,
    ) -> c_int;
}

extern "C" fn vec_png_writer(
    closure: *mut c_void,
    data: *const c_uchar,
    length: c_uint,
) -> c_int {
    if closure.is_null() || data.is_null() || length == 0 {
        return CAIRO_STATUS_SUCCESS;
    }
    unsafe {
        let out = &mut *(closure as *mut Vec<u8>);
        let slice = std::slice::from_raw_parts(data, length as usize);
        out.extend_from_slice(slice);
    }
    CAIRO_STATUS_SUCCESS
}

fn take_gerror(err: *mut GError) -> String {
    if err.is_null() {
        return "Error desconocido de GLib/Poppler".to_string();
    }
    unsafe {
        let msg = if (*err).message.is_null() {
            "Error de Poppler".to_string()
        } else {
            CStr::from_ptr((*err).message)
                .to_string_lossy()
                .into_owned()
        };
        g_error_free(err);
        msg
    }
}

struct PopplerDocHandle {
    doc: *mut PopplerDocument,
    num_pages: usize,
    width_pt: f64,
    height_pt: f64,
}

// El acceso a `doc` siempre ocurre bajo un Mutex por documento.
unsafe impl Send for PopplerDocHandle {}

impl Drop for PopplerDocHandle {
    fn drop(&mut self) {
        if !self.doc.is_null() {
            unsafe {
                g_object_unref(self.doc as *mut c_void);
            }
            self.doc = ptr::null_mut();
        }
    }
}

impl PopplerDocHandle {
    fn open(path: &PathBuf) -> Result<Self, String> {
        let path_str = path.to_string_lossy();
        let c_path = CString::new(path_str.as_ref())
            .map_err(|_| "Ruta de archivo inválida (contiene bytes nulos)")?;

        unsafe {
            let mut err: *mut GError = ptr::null_mut();
            let uri = g_filename_to_uri(c_path.as_ptr(), ptr::null(), &mut err);
            if uri.is_null() {
                return Err(format!("No se pudo convertir ruta a URI: {}", take_gerror(err)));
            }
            let doc = poppler_document_new_from_file(uri, ptr::null(), &mut err);
            g_free(uri as *mut c_void);
            if doc.is_null() {
                return Err(format!("No se pudo abrir PDF con Poppler: {}", take_gerror(err)));
            }

            let n_pages = poppler_document_get_n_pages(doc).max(0) as usize;
            let mut width_pt = 612.0_f64;
            let mut height_pt = 792.0_f64;
            if n_pages > 0 {
                let first = poppler_document_get_page(doc, 0);
                if !first.is_null() {
                    let (mut w, mut h) = (0.0_f64, 0.0_f64);
                    poppler_page_get_size(first, &mut w, &mut h);
                    if w > 10.0 && h > 10.0 {
                        width_pt = w;
                        height_pt = h;
                    }
                    g_object_unref(first as *mut c_void);
                }
            }

            Ok(Self {
                doc,
                num_pages: n_pages.max(1),
                width_pt,
                height_pt,
            })
        }
    }

    fn render_page_png(&mut self, page_index: usize, dpi: u32, scale_to: u32) -> Result<Vec<u8>, String> {
        if page_index >= self.num_pages {
            return Err(format!("Índice de página fuera de rango: {page_index}"));
        }

        unsafe {
            let page = poppler_document_get_page(self.doc, page_index as c_int);
            if page.is_null() {
                return Err(format!("Poppler no pudo cargar la página {}", page_index + 1));
            }

            let (mut w_pt, mut h_pt) = (self.width_pt, self.height_pt);
            poppler_page_get_size(page, &mut w_pt, &mut h_pt);
            if w_pt < 1.0 || h_pt < 1.0 {
                w_pt = 612.0;
                h_pt = 792.0;
            }

            let scale = if scale_to > 0 {
                (scale_to as f64) / w_pt.max(h_pt).max(1.0)
            } else {
                (dpi as f64) / 72.0
            };

            let target_w = ((w_pt * scale).round() as c_int).clamp(1, 2400);
            let target_h = ((h_pt * scale).round() as c_int).clamp(1, 3200);

            let surface = cairo_image_surface_create(CAIRO_FORMAT_RGB24, target_w, target_h);
            if surface.is_null() {
                g_object_unref(page as *mut c_void);
                return Err("No se pudo crear superficie Cairo".to_string());
            }

            let cr = cairo_create(surface);
            cairo_set_source_rgb(cr, 1.0, 1.0, 1.0);
            cairo_paint(cr);
            cairo_scale(cr, (target_w as f64) / w_pt, (target_h as f64) / h_pt);
            poppler_page_render(page, cr);
            cairo_destroy(cr);
            g_object_unref(page as *mut c_void);

            let mut png_bytes: Vec<u8> = Vec::with_capacity(64 * 1024);
            let status = cairo_surface_write_to_png_stream(
                surface,
                vec_png_writer,
                (&mut png_bytes as *mut Vec<u8>) as *mut c_void,
            );
            cairo_surface_destroy(surface);

            if status != CAIRO_STATUS_SUCCESS || png_bytes.is_empty() {
                return Err("Error al codificar página Cairo a PNG".to_string());
            }
            Ok(png_bytes)
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NativePdfInfo {
    pub doc_id: String,
    pub num_pages: usize,
    pub width_pt: f64,
    pub height_pt: f64,
    pub rotation_deg: u16,
}

#[derive(Clone)]
pub struct NativePdfState {
    docs: Arc<Mutex<HashMap<String, Arc<Mutex<PopplerDocHandle>>>>>,
    /// LRU acotada de buffers PNG ya renderizados (máx. 12 páginas).
    cache: Arc<Mutex<VecDeque<(String, Vec<u8>)>>>,
}

impl NativePdfState {
    pub fn new() -> Self {
        Self {
            docs: Arc::new(Mutex::new(HashMap::new())),
            cache: Arc::new(Mutex::new(VecDeque::new())),
        }
    }

    fn cache_key(doc_id: &str, page_index: usize, dpi: u32, scale: u32) -> String {
        format!("{doc_id}:{page_index}:{dpi}:{scale}")
    }

    fn get_cached(&self, key: &str) -> Option<Vec<u8>> {
        let mut cache = self.cache.lock().ok()?;
        let pos = cache.iter().position(|(k, _)| k == key)?;
        let entry = cache.remove(pos)?;
        let bytes = entry.1.clone();
        cache.push_back(entry);
        Some(bytes)
    }

    fn put_cached(&self, key: String, bytes: Vec<u8>) {
        if let Ok(mut cache) = self.cache.lock() {
            if let Some(pos) = cache.iter().position(|(k, _)| k == &key) {
                cache.remove(pos);
            }
            while cache.len() >= MAX_CACHED_PAGES {
                cache.pop_front();
            }
            cache.push_back((key, bytes));
        }
    }

    fn evict_doc(&self, doc_id: &str) {
        let prefix = format!("{doc_id}:");
        if let Ok(mut cache) = self.cache.lock() {
            cache.retain(|(k, _)| !k.starts_with(&prefix));
        }
    }

    fn evict_outside(&self, doc_id: &str, min_page: usize, max_page: usize) {
        let prefix = format!("{doc_id}:");
        if let Ok(mut cache) = self.cache.lock() {
            cache.retain(|(k, _)| {
                if !k.starts_with(&prefix) {
                    return true;
                }
                let rest = &k[prefix.len()..];
                if let Some(page_str) = rest.split(':').next() {
                    if let Ok(page) = page_str.parse::<usize>() {
                        return page >= min_page && page <= max_page;
                    }
                }
                true
            });
        }
    }

    fn render_page(
        &self,
        doc_id: &str,
        page_index: usize,
        dpi: u32,
        scale: u32,
    ) -> Result<Vec<u8>, String> {
        let clamped_dpi = dpi.clamp(36, 180);
        let clamped_scale = if scale > 0 { scale.clamp(48, 2000) } else { 0 };
        let key = Self::cache_key(doc_id, page_index, clamped_dpi, clamped_scale);

        if let Some(bytes) = self.get_cached(&key) {
            return Ok(bytes);
        }

        let doc_arc = {
            let docs = self.docs.lock().map_err(|_| "Estado de PDF bloqueado")?;
            docs.get(doc_id)
                .cloned()
                .ok_or_else(|| format!("Documento PDF nativo no encontrado: {doc_id}"))?
        };

        let png = {
            let mut doc = doc_arc.lock().map_err(|_| "Documento PDF ocupado")?;
            doc.render_page_png(page_index, clamped_dpi, clamped_scale)?
        };

        self.put_cached(key, png.clone());
        Ok(png)
    }
}

#[tauri::command]
pub fn native_pdf_open(
    path: String,
    state: State<'_, NativePdfState>,
) -> Result<NativePdfInfo, String> {
    let pb = PathBuf::from(&path);
    if !pb.exists() {
        return Err(format!("El archivo no existe: {path}"));
    }
    let handle = PopplerDocHandle::open(&pb)?;
    let info = NativePdfInfo {
        doc_id: format!("npdf-{}", NEXT_DOC_ID.fetch_add(1, Ordering::Relaxed)),
        num_pages: handle.num_pages,
        width_pt: handle.width_pt,
        height_pt: handle.height_pt,
        rotation_deg: 0,
    };
    let mut docs = state.docs.lock().map_err(|_| "Estado de PDF bloqueado")?;
    docs.insert(info.doc_id.clone(), Arc::new(Mutex::new(handle)));
    Ok(info)
}

#[tauri::command]
pub fn native_pdf_close(doc_id: String, state: State<'_, NativePdfState>) {
    if let Ok(mut docs) = state.docs.lock() {
        docs.remove(&doc_id);
    }
    state.evict_doc(&doc_id);
}

#[tauri::command]
pub fn native_pdf_evict_outside(
    doc_id: String,
    min_page: usize,
    max_page: usize,
    state: State<'_, NativePdfState>,
) {
    state.evict_outside(&doc_id, min_page, max_page);
}

#[tauri::command]
pub fn native_pdf_prefetch(
    doc_id: String,
    pages: Vec<usize>,
    dpi: u32,
    state: State<'_, NativePdfState>,
) {
    let cloned = state.inner().clone();
    std::thread::spawn(move || {
        for page_index in pages.into_iter().take(3) {
            let _ = cloned.render_page(&doc_id, page_index, dpi, 0);
        }
    });
}

fn parse_query_params(query: &str) -> HashMap<String, String> {
    let mut map = HashMap::new();
    for pair in query.split('&') {
        if pair.is_empty() {
            continue;
        }
        let mut it = pair.splitn(2, '=');
        let key = it.next().unwrap_or("");
        let val = it.next().unwrap_or("");
        if !key.is_empty() {
            map.insert(key.to_string(), val.to_string());
        }
    }
    map
}

fn text_response(status: StatusCode, msg: &str) -> Response<Vec<u8>> {
    Response::builder()
        .status(status)
        .header(header::CONTENT_TYPE, "text/plain; charset=utf-8")
        .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
        .body(msg.as_bytes().to_vec())
        .unwrap_or_else(|_| Response::new(Vec::new()))
}

/// Protocolo binario `weavepdf://localhost/page?doc=<id>&page=<0-based>&dpi=<n>&scale=<n>`
pub fn handle_weavepdf_request<R: tauri::Runtime>(
    ctx: UriSchemeContext<'_, R>,
    request: Request<Vec<u8>>,
) -> Response<Vec<u8>> {
    let app: &AppHandle<R> = ctx.app_handle();
    let Some(state) = app.try_state::<NativePdfState>() else {
        return text_response(StatusCode::INTERNAL_SERVER_ERROR, "NativePdfState no disponible");
    };

    let uri = request.uri();
    if uri.path() != "/page" {
        return text_response(StatusCode::NOT_FOUND, "Ruta no encontrada");
    }

    let params = parse_query_params(uri.query().unwrap_or(""));
    let Some(doc_id) = params.get("doc") else {
        return text_response(StatusCode::BAD_REQUEST, "Falta parámetro doc");
    };
    let page_index: usize = params
        .get("page")
        .and_then(|s| s.parse().ok())
        .unwrap_or(0);
    let dpi: u32 = params
        .get("dpi")
        .and_then(|s| s.parse().ok())
        .unwrap_or(110);
    let scale: u32 = params
        .get("scale")
        .and_then(|s| s.parse().ok())
        .unwrap_or(0);

    match state.render_page(doc_id, page_index, dpi, scale) {
        Ok(bytes) => Response::builder()
            .status(StatusCode::OK)
            .header(header::CONTENT_TYPE, "image/png")
            .header(header::CACHE_CONTROL, "no-store")
            .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
            .body(bytes)
            .unwrap_or_else(|_| text_response(StatusCode::INTERNAL_SERVER_ERROR, "Error de respuesta")),
        Err(err) => text_response(StatusCode::INTERNAL_SERVER_ERROR, &err),
    }
}
