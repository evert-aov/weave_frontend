/* Worker dedicado de Pyodide en el mismo origen ('self') para ejecución Python offline y segura bajo CSP. */
const CDN_INDEX_URL = 'https://cdn.jsdelivr.net/pyodide/v0.29.5/full/';

function resolveLocalBaseUrl() {
  try {
    return new URL('./', self.location.href).href;
  } catch {
    return '';
  }
}

let pyodideReady = null;

async function initPyodideFromBase(baseUrl, useCdnPackages) {
  if (!baseUrl) {
    throw new Error('No se pudo resolver la ruta base de Pyodide.');
  }
  if (typeof self.loadPyodide !== 'function') {
    importScripts(baseUrl + 'pyodide.js');
  }
  return self.loadPyodide({
    indexURL: baseUrl,
    packageBaseUrl: useCdnPackages ? CDN_INDEX_URL : baseUrl,
  });
}

async function ensurePyodide() {
  if (!pyodideReady) {
    const localBaseUrl = resolveLocalBaseUrl();
    pyodideReady = (async () => {
      try {
        return await initPyodideFromBase(localBaseUrl, true);
      } catch (localErr) {
        if (!localBaseUrl || localBaseUrl === CDN_INDEX_URL) {
          throw localErr;
        }
        try {
          return await initPyodideFromBase(CDN_INDEX_URL, true);
        } catch {
          throw localErr;
        }
      }
    })().catch((err) => {
      pyodideReady = null;
      throw err;
    });
  }
  return pyodideReady;
}

const PYTHON_RUNNER_WRAPPER = `
import sys, io, traceback
_buf_out = io.StringIO()
_buf_err = io.StringIO()
_old_out, _old_err = sys.stdout, sys.stderr
sys.stdout, sys.stderr = _buf_out, _buf_err
try:
    _ns = {"__name__": "__main__"}
    exec(compile(__weave_user_code__, "<block>", "exec"), _ns)
except Exception:
    traceback.print_exc(file=_buf_err)
finally:
    sys.stdout, sys.stderr = _old_out, _old_err
(_buf_out.getvalue(), _buf_err.getvalue())
`;

self.onmessage = async (event) => {
  const { id, code } = event.data || {};
  let execStarted = performance.now();
  try {
    const py = await ensurePyodide();
    self.postMessage({ id, phase: 'running' });
    execStarted = performance.now();
    py.globals.set('__weave_user_code__', typeof code === 'string' ? code : String(code ?? ''));
    const payload = await py.runPythonAsync(PYTHON_RUNNER_WRAPPER);
    const out = payload && typeof payload.toJs === 'function' ? payload.toJs() : ['', ''];
    if (payload && typeof payload.destroy === 'function') {
      payload.destroy();
    }
    try {
      py.globals.delete('__weave_user_code__');
    } catch {
      /* noop */
    }
    self.postMessage({
      id,
      stdout: out[0] || '',
      stderr: out[1] || '',
      durationMs: Math.round(performance.now() - execStarted),
    });
  } catch (err) {
    const detail = err && err.message ? err.message : String(err);
    self.postMessage({
      id,
      stdout: '',
      stderr: 'Error Pyodide: ' + detail,
      durationMs: Math.round(performance.now() - execStarted),
    });
  }
};
