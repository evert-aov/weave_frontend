mod native_pdf;

use std::collections::HashMap;
use std::fs::File;
use std::io::{BufWriter, Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use tauri::ipc::{InvokeBody, Request, Response};
use tauri::{Emitter, Manager, State};

struct LaunchFileState(Mutex<Option<String>>);

struct PendingWrite {
    target: PathBuf,
    temp: PathBuf,
    writer: BufWriter<File>,
}

struct PendingWritesState {
    next_id: AtomicU64,
    writes: Mutex<HashMap<String, PendingWrite>>,
}

impl PendingWritesState {
    fn new() -> Self {
        Self {
            next_id: AtomicU64::new(1),
            writes: Mutex::new(HashMap::new()),
        }
    }
}

fn is_supported_office_file(path: &str) -> bool {
    let lower = path.to_ascii_lowercase();
    lower.ends_with(".docx")
        || lower.ends_with(".xlsx")
        || lower.ends_with(".pdf")
        || lower.ends_with(".tex")
        || lower.ends_with(".weave.json")
        || lower.ends_with(".json")
}

fn find_supported_file_arg<'a, I>(args: I, cwd: Option<&str>) -> Option<String>
where
    I: IntoIterator<Item = &'a str>,
{
    for arg in args {
        if arg.starts_with('-') || !is_supported_office_file(arg) {
            continue;
        }
        let candidate = Path::new(arg);
        let resolved: PathBuf = if candidate.is_absolute() {
            candidate.to_path_buf()
        } else if let Some(base) = cwd {
            Path::new(base).join(candidate)
        } else {
            candidate.to_path_buf()
        };
        if resolved.exists() {
            return Some(resolved.to_string_lossy().into_owned());
        }
    }
    None
}

fn percent_decode_utf8(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            let hex = std::str::from_utf8(&bytes[i + 1..i + 3]).ok();
            if let Some(val) = hex.and_then(|h| u8::from_str_radix(h, 16).ok()) {
                out.push(val);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

#[tauri::command]
fn get_launch_file(state: State<'_, LaunchFileState>) -> Option<String> {
    let mut guard = state.0.lock().ok()?;
    guard.take()
}

#[tauri::command]
fn pick_local_file(kind: Option<String>) -> Option<String> {
    let mut dialog = rfd::FileDialog::new();
    match kind.as_deref() {
        Some("doc") => {
            dialog = dialog.add_filter("Word (.docx)", &["docx"]);
        }
        Some("sheet") => {
            dialog = dialog.add_filter("Excel (.xlsx)", &["xlsx"]);
        }
        Some("pdf") => {
            dialog = dialog.add_filter("PDF (.pdf)", &["pdf"]);
        }
        Some("latex") => {
            dialog = dialog.add_filter("LaTeX (.tex)", &["tex"]);
        }
        Some("block") | Some("canvas") | Some("slide") | Some("weave") => {
            dialog = dialog.add_filter("Weave Document (.weave.json, .json)", &["json"]);
        }
        _ => {
            dialog = dialog.add_filter(
                "Documentos Weave (.docx, .xlsx, .pdf, .tex, .weave.json)",
                &["docx", "xlsx", "pdf", "tex", "json"],
            );
        }
    }
    dialog.pick_file().map(|p| p.to_string_lossy().into_owned())
}

#[tauri::command]
fn pick_save_file(default_name: Option<String>, kind: Option<String>) -> Option<String> {
    let mut dialog = rfd::FileDialog::new();
    match kind.as_deref() {
        Some("doc") => {
            dialog = dialog.add_filter("Word (.docx)", &["docx"]);
        }
        Some("sheet") => {
            dialog = dialog.add_filter("Excel (.xlsx)", &["xlsx"]);
        }
        Some("pdf") => {
            dialog = dialog.add_filter("PDF (.pdf)", &["pdf"]);
        }
        Some("latex") => {
            dialog = dialog.add_filter("LaTeX (.tex)", &["tex"]);
        }
        Some("block") | Some("canvas") | Some("slide") | Some("weave") => {
            dialog = dialog.add_filter("Weave Document (.weave.json)", &["json"]);
        }
        _ => {
            dialog = dialog.add_filter("Todos los archivos", &["*"]);
        }
    }
    if let Some(name) = default_name.filter(|n| !n.trim().is_empty()) {
        dialog = dialog.set_file_name(name);
    }
    dialog.save_file().map(|p| p.to_string_lossy().into_owned())
}

#[tauri::command]
fn read_local_file(path: String) -> Result<Response, String> {
    let bytes = std::fs::read(&path).map_err(|e| format!("No se pudo leer \"{path}\": {e}"))?;
    Ok(Response::new(bytes))
}

#[tauri::command]
fn get_local_file_size(path: String) -> Result<u64, String> {
    let meta = std::fs::metadata(&path)
        .map_err(|e| format!("No se pudo consultar tamaño de \"{path}\": {e}"))?;
    Ok(meta.len())
}

#[tauri::command]
fn read_local_file_range(path: String, offset: u64, length: usize) -> Result<Response, String> {
    let mut file =
        File::open(&path).map_err(|e| format!("No se pudo abrir \"{path}\": {e}"))?;
    file.seek(SeekFrom::Start(offset))
        .map_err(|e| format!("Error al posicionar lectura en \"{path}\": {e}"))?;
    let capped = length.min(4 * 1024 * 1024);
    let mut buf = vec![0u8; capped];
    let mut total = 0usize;
    while total < capped {
        let n = file
            .read(&mut buf[total..])
            .map_err(|e| format!("Error leyendo rango de \"{path}\": {e}"))?;
        if n == 0 {
            break;
        }
        total += n;
    }
    buf.truncate(total);
    Ok(Response::new(buf))
}

#[tauri::command]
fn write_local_file(request: Request<'_>) -> Result<(), String> {
    let encoded_path = request
        .headers()
        .get("x-file-path")
        .and_then(|v| v.to_str().ok())
        .ok_or_else(|| "Falta el encabezado x-file-path".to_string())?;
    let path = percent_decode_utf8(encoded_path);
    match request.body() {
        InvokeBody::Raw(bytes) => {
            std::fs::write(&path, bytes).map_err(|e| format!("No se pudo guardar \"{path}\": {e}"))
        }
        _ => Err("Se esperaba cuerpo binario (Raw)".to_string()),
    }
}

#[tauri::command]
fn run_ocr_image(request: Request<'_>) -> Result<String, String> {
    let lang = request
        .headers()
        .get("x-ocr-lang")
        .and_then(|v| v.to_str().ok())
        .filter(|s| !s.trim().is_empty())
        .unwrap_or("spa+eng")
        .to_string();
    let bytes = match request.body() {
        InvokeBody::Raw(b) => b,
        _ => return Err("Se esperaba imagen PNG binaria (Raw)".to_string()),
    };
    let unique = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let tmp_path = std::env::temp_dir().join(format!("weave-ocr-{}-{}.png", std::process::id(), unique));
    std::fs::write(&tmp_path, bytes)
        .map_err(|e| format!("No se pudo escribir imagen temporal para OCR: {e}"))?;

    let output = std::process::Command::new("tesseract")
        .arg(&tmp_path)
        .arg("stdout")
        .arg("-l")
        .arg(&lang)
        .arg("tsv")
        .output();
    let _ = std::fs::remove_file(&tmp_path);

    let out = output.map_err(|e| {
        format!("No se pudo ejecutar tesseract (instala tesseract y tesseract-data-spa): {e}")
    })?;
    if !out.status.success() {
        let stderr = String::from_utf8_lossy(&out.stderr);
        return Err(format!("Error en tesseract OCR: {stderr}"));
    }
    Ok(String::from_utf8_lossy(&out.stdout).into_owned())
}

#[tauri::command]
fn write_local_file_begin(
    path: String,
    state: State<'_, PendingWritesState>,
) -> Result<String, String> {
    let target = PathBuf::from(&path);
    let parent = target
        .parent()
        .filter(|p| !p.as_os_str().is_empty())
        .unwrap_or_else(|| Path::new("."));
    let file_name = target
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("document");
    let seq = state.next_id.fetch_add(1, Ordering::Relaxed);
    let write_id = format!("w-{}-{}", std::process::id(), seq);
    let temp = parent.join(format!(".{file_name}.weave.{write_id}.tmp"));
    let file = File::create(&temp)
        .map_err(|e| format!("No se pudo crear archivo temporal para \"{path}\": {e}"))?;
    let mut map = state
        .writes
        .lock()
        .map_err(|_| "No se pudo bloquear el estado de escritura".to_string())?;
    map.insert(
        write_id.clone(),
        PendingWrite {
            target,
            temp,
            writer: BufWriter::with_capacity(256 * 1024, file),
        },
    );
    Ok(write_id)
}

#[tauri::command]
fn write_local_file_chunk(
    request: Request<'_>,
    state: State<'_, PendingWritesState>,
) -> Result<(), String> {
    let write_id = request
        .headers()
        .get("x-write-id")
        .and_then(|v| v.to_str().ok())
        .ok_or_else(|| "Falta el encabezado x-write-id".to_string())?
        .to_string();
    let bytes = match request.body() {
        InvokeBody::Raw(b) => b,
        _ => return Err("Se esperaba cuerpo binario (Raw)".to_string()),
    };
    let mut map = state
        .writes
        .lock()
        .map_err(|_| "No se pudo bloquear el estado de escritura".to_string())?;
    let pending = map
        .get_mut(&write_id)
        .ok_or_else(|| "Sesión de escritura no encontrada".to_string())?;
    pending
        .writer
        .write_all(bytes)
        .map_err(|e| format!("Error escribiendo bloque: {e}"))
}

#[tauri::command]
fn write_local_file_commit(
    write_id: String,
    state: State<'_, PendingWritesState>,
) -> Result<(), String> {
    let mut pending = {
        let mut map = state
            .writes
            .lock()
            .map_err(|_| "No se pudo bloquear el estado de escritura".to_string())?;
        map.remove(&write_id)
            .ok_or_else(|| "Sesión de escritura no encontrada".to_string())?
    };
    pending
        .writer
        .flush()
        .map_err(|e| format!("Error al vaciar búfer de escritura: {e}"))?;
    drop(pending.writer);
    if let Err(rename_err) = std::fs::rename(&pending.temp, &pending.target) {
        std::fs::copy(&pending.temp, &pending.target).map_err(|copy_err| {
            let _ = std::fs::remove_file(&pending.temp);
            format!("No se pudo reemplazar el archivo ({rename_err} / {copy_err})")
        })?;
        let _ = std::fs::remove_file(&pending.temp);
    }
    Ok(())
}

#[tauri::command]
fn write_local_file_abort(write_id: String, state: State<'_, PendingWritesState>) {
    if let Ok(mut map) = state.writes.lock() {
        if let Some(pending) = map.remove(&write_id) {
            drop(pending.writer);
            let _ = std::fs::remove_file(&pending.temp);
        }
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let raw_args: Vec<String> = std::env::args().skip(1).collect();
    let initial_file = find_supported_file_arg(raw_args.iter().map(String::as_str), None);

    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, argv, cwd| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.show();
                let _ = window.set_focus();
            }
            if let Some(file_path) =
                find_supported_file_arg(argv.iter().skip(1).map(String::as_str), Some(cwd.as_str()))
            {
                if let Some(state) = app.try_state::<LaunchFileState>() {
                    if let Ok(mut guard) = state.0.lock() {
                        *guard = Some(file_path.clone());
                    }
                }
                let _ = app.emit("open-local-file", file_path);
            }
        }))
        .manage(LaunchFileState(Mutex::new(initial_file)))
        .manage(PendingWritesState::new())
        .manage(native_pdf::NativePdfState::new())
        .register_uri_scheme_protocol("weavepdf", native_pdf::handle_weavepdf_request)
        .invoke_handler(tauri::generate_handler![
            get_launch_file,
            pick_local_file,
            pick_save_file,
            read_local_file,
            get_local_file_size,
            read_local_file_range,
            run_ocr_image,
            write_local_file,
            write_local_file_begin,
            write_local_file_chunk,
            write_local_file_commit,
            write_local_file_abort,
            native_pdf::native_pdf_open,
            native_pdf::native_pdf_close,
            native_pdf::native_pdf_evict_outside,
            native_pdf::native_pdf_prefetch
        ])
        .run(tauri::generate_context!())
        .expect("error while running Weave Tauri application");
}
