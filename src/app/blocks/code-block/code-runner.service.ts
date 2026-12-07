import { Injectable, OnDestroy } from '@angular/core';

export interface CodeExecutionResult {
  stdout: string;
  stderr: string;
  returnValue?: string;
  durationMs: number;
  timedOut?: boolean;
}

const EXECUTABLE_LANGUAGES = new Set(['javascript', 'typescript', 'python']);
const PYODIDE_VERSION = '0.29.5';
const PYODIDE_CDN_INDEX_URL = `https://cdn.jsdelivr.net/pyodide/v${PYODIDE_VERSION}/full/`;
const PYODIDE_LOCAL_WORKER_PATH = 'vendor/pyodide/pyodide-worker.js';
const PYODIDE_INIT_TIMEOUT_MS = 45_000;
const PYODIDE_EXEC_TIMEOUT_MS = 25_000;
const JS_EXEC_TIMEOUT_MS = 8_000;

export function isExecutableLanguage(language: string): boolean {
  return EXECUTABLE_LANGUAGES.has((language || '').trim().toLowerCase());
}

export function resolvePyodideWorkerUrl(): string {
  const base =
    (typeof document !== 'undefined' && document.baseURI) ||
    (typeof globalThis !== 'undefined' && globalThis.location?.href) ||
    'http://localhost/';
  try {
    return new URL(PYODIDE_LOCAL_WORKER_PATH, base).href;
  } catch {
    return `/${PYODIDE_LOCAL_WORKER_PATH}`;
  }
}

/** Eliminación ligera de anotaciones TS comunes para ejecución directa en Worker JS. */
export function stripBasicTypeScriptTypes(source: string): string {
  return (source || '')
    .replace(/^\s*(?:export\s+)?interface\s+[A-Za-z_]\w*\s*\{[\s\S]*?\}\s*$/gm, '')
    .replace(/^\s*(?:export\s+)?type\s+[A-Za-z_]\w*\s*=[^;\n]+;?\s*$/gm, '')
    .replace(
      /\b(function\s+[A-Za-z_]\w*\s*)\(([^)]*)\)(?:\s*:\s*[A-Za-z0-9_<>\[\]|&.\s]+?)?(\s*\{)/g,
      (_match, prefix: string, params: string, brace: string) => {
        const cleanParams = params.replace(
          /\b([A-Za-z_]\w*)\??\s*:\s*[A-Za-z0-9_<>\[\]|&.]+(?:\s*(?:\||&)\s*[A-Za-z0-9_<>\[\]|&.]+)*(?=\s*(?:[,=]|$))/g,
          '$1',
        );
        return `${prefix}(${cleanParams})${brace}`;
      },
    )
    .replace(
      /(\b(?:const|let|var)\s+[A-Za-z_]\w*)\s*:\s*[A-Za-z0-9_<>\[\]|& ]+=/g,
      '$1 =',
    );
}

/**
 * Construye el script aislado de ejecución JS sin usar eval/new Function,
 * manteniendo compatibilidad estricta con CSP (`script-src 'self'`).
 */
export function buildJsWorkerSource(userCode: string): string {
  return `
(async () => {
  const logs = [];
  const errors = [];
  const formatVal = (v) => {
    if (v === undefined) return 'undefined';
    if (v === null) return 'null';
    if (typeof v === 'object') {
      try { return JSON.stringify(v, null, 2); } catch { return String(v); }
    }
    return String(v);
  };
  const origLog = console.log;
  const origInfo = console.info;
  const origWarn = console.warn;
  const origError = console.error;
  console.log = (...args) => logs.push(args.map(formatVal).join(' '));
  console.info = (...args) => logs.push(args.map(formatVal).join(' '));
  console.warn = (...args) => logs.push('[warn] ' + args.map(formatVal).join(' '));
  console.error = (...args) => errors.push(args.map(formatVal).join(' '));
  const started = performance.now();
  try {
    const result = await (async function () {
${userCode}
    })();
    self.postMessage({
      stdout: logs.join('\\n'),
      stderr: errors.join('\\n'),
      returnValue: result === undefined ? undefined : formatVal(result),
      durationMs: Math.round(performance.now() - started),
    });
  } catch (err) {
    errors.push(err && err.stack ? String(err.stack) : String(err));
    self.postMessage({
      stdout: logs.join('\\n'),
      stderr: errors.join('\\n'),
      durationMs: Math.round(performance.now() - started),
    });
  } finally {
    console.log = origLog;
    console.info = origInfo;
    console.warn = origWarn;
    console.error = origError;
  }
})();
`;
}

const PYODIDE_CDN_FALLBACK_WORKER_SOURCE = `
let pyodideReady = null;
async function ensurePyodide() {
  if (!pyodideReady) {
    pyodideReady = (async () => {
      importScripts('${PYODIDE_CDN_INDEX_URL}pyodide.js');
      return loadPyodide({ indexURL: '${PYODIDE_CDN_INDEX_URL}' });
    })().catch((err) => {
      pyodideReady = null;
      throw err;
    });
  }
  return pyodideReady;
}
self.onmessage = async (event) => {
  const { id, code } = event.data || {};
  let started = performance.now();
  try {
    const py = await ensurePyodide();
    self.postMessage({ id, phase: 'running' });
    started = performance.now();
    py.globals.set('__weave_user_code__', typeof code === 'string' ? code : String(code ?? ''));
    const payload = await py.runPythonAsync(\`
import sys, io, traceback
_buf_out = io.StringIO()
_buf_err = io.StringIO()
_old_out, _old_err = sys.stdout, sys.stderr
sys.stdout, sys.stderr = _buf_out, _buf_err
try:
    exec(compile(__weave_user_code__, "<block>", "exec"), {"__name__": "__main__"})
except Exception:
    traceback.print_exc(file=_buf_err)
finally:
    sys.stdout, sys.stderr = _old_out, _old_err
(_buf_out.getvalue(), _buf_err.getvalue())
\`);
    const out = payload && typeof payload.toJs === 'function' ? payload.toJs() : ['', ''];
    if (payload && typeof payload.destroy === 'function') payload.destroy();
    self.postMessage({
      id,
      stdout: out[0] || '',
      stderr: out[1] || '',
      durationMs: Math.round(performance.now() - started),
    });
  } catch (err) {
    self.postMessage({
      id,
      stdout: '',
      stderr: 'Error Pyodide: ' + (err && err.message ? err.message : String(err)),
      durationMs: Math.round(performance.now() - started),
    });
  }
};
`;

@Injectable({ providedIn: 'root' })
export class CodeRunnerService implements OnDestroy {
  private pythonWorker: Worker | null = null;
  private pythonWorkerUrl: string | null = null;
  private pythonWorkerIsBlob = false;
  private pythonCdnFallbackAttempted = false;
  private runSeq = 0;

  async run(language: string, code: string): Promise<CodeExecutionResult> {
    const lang = (language || '').trim().toLowerCase();
    if (!isExecutableLanguage(lang)) {
      return {
        stdout: '',
        stderr: `El lenguaje "${language}" no admite ejecución directa en navegador.`,
        durationMs: 0,
      };
    }
    if (typeof Worker === 'undefined' || typeof Blob === 'undefined' || typeof URL === 'undefined') {
      return {
        stdout: '',
        stderr: 'Web Workers no disponibles en este entorno.',
        durationMs: 0,
      };
    }
    if (lang === 'python') {
      return this.runPython(code);
    }
    const jsCode = lang === 'typescript' ? stripBasicTypeScriptTypes(code) : code;
    return this.runJavaScript(jsCode);
  }

  private runJavaScript(code: string): Promise<CodeExecutionResult> {
    return new Promise((resolve) => {
      const blob = new Blob([buildJsWorkerSource(code)], { type: 'application/javascript' });
      const url = URL.createObjectURL(blob);
      const worker = new Worker(url);
      let settled = false;

      const cleanup = () => {
        worker.terminate();
        URL.revokeObjectURL(url);
      };

      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve({
          stdout: '',
          stderr: 'Tiempo de ejecución excedido (8 s). Posible bucle infinito.',
          durationMs: JS_EXEC_TIMEOUT_MS,
          timedOut: true,
        });
      }, JS_EXEC_TIMEOUT_MS);

      worker.onmessage = (event: MessageEvent<CodeExecutionResult>) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        cleanup();
        resolve(event.data);
      };

      worker.onerror = (err) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        cleanup();
        resolve({
          stdout: '',
          stderr: err?.message || 'Error inesperado en Worker JS.',
          durationMs: 0,
        });
      };
    });
  }

  private ensurePythonWorker(useBlobFallback: boolean): Worker {
    if (this.pythonWorker && this.pythonWorkerIsBlob === useBlobFallback) {
      return this.pythonWorker;
    }
    this.terminatePythonWorker();
    if (useBlobFallback) {
      const blob = new Blob([PYODIDE_CDN_FALLBACK_WORKER_SOURCE], { type: 'application/javascript' });
      this.pythonWorkerUrl = URL.createObjectURL(blob);
      this.pythonWorker = new Worker(this.pythonWorkerUrl);
      this.pythonWorkerIsBlob = true;
    } else {
      this.pythonWorkerUrl = resolvePyodideWorkerUrl();
      this.pythonWorker = new Worker(this.pythonWorkerUrl);
      this.pythonWorkerIsBlob = false;
    }
    return this.pythonWorker;
  }

  private runPython(code: string, useBlobFallback = false): Promise<CodeExecutionResult> {
    return new Promise((resolve) => {
      let worker: Worker;
      try {
        worker = this.ensurePythonWorker(useBlobFallback);
      } catch (err: any) {
        if (!useBlobFallback && !this.pythonCdnFallbackAttempted) {
          this.pythonCdnFallbackAttempted = true;
          this.runPython(code, true).then(resolve);
          return;
        }
        resolve({
          stdout: '',
          stderr: err?.message || 'No se pudo iniciar el entorno Python (Pyodide).',
          durationMs: 0,
        });
        return;
      }

      const id = ++this.runSeq;
      let settled = false;
      let phase: 'init' | 'running' = 'init';

      const armTimeout = (ms: number, message: string) =>
        setTimeout(() => {
          if (settled) return;
          settled = true;
          worker.removeEventListener('message', onMsg);
          worker.removeEventListener('error', onErr);
          this.terminatePythonWorker();
          resolve({
            stdout: '',
            stderr: message,
            durationMs: ms,
            timedOut: true,
          });
        }, ms);

      let timer = armTimeout(
        PYODIDE_INIT_TIMEOUT_MS,
        'La inicialización de Python (Pyodide) superó 45 s y se detuvo.',
      );

      const onMsg = (
        event: MessageEvent<Partial<CodeExecutionResult> & { id: number; phase?: 'running' }>,
      ) => {
        if (event.data?.id !== id || settled) return;
        if (event.data.phase === 'running' && phase === 'init') {
          phase = 'running';
          clearTimeout(timer);
          timer = armTimeout(
            PYODIDE_EXEC_TIMEOUT_MS,
            'La ejecución Python (Pyodide) superó 25 s y se detuvo.',
          );
          return;
        }
        settled = true;
        clearTimeout(timer);
        worker.removeEventListener('message', onMsg);
        worker.removeEventListener('error', onErr);
        resolve({
          stdout: event.data.stdout || '',
          stderr: event.data.stderr || '',
          durationMs: event.data.durationMs ?? 0,
        });
      };

      const onErr = (err: ErrorEvent) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        worker.removeEventListener('message', onMsg);
        worker.removeEventListener('error', onErr);
        this.terminatePythonWorker();

        if (!useBlobFallback && !this.pythonCdnFallbackAttempted) {
          this.pythonCdnFallbackAttempted = true;
          this.runPython(code, true).then(resolve);
          return;
        }

        resolve({
          stdout: '',
          stderr:
            err?.message ||
            'No se pudo inicializar Pyodide. Verifica que /vendor/pyodide/ esté disponible o la conexión de red.',
          durationMs: 0,
        });
      };

      worker.addEventListener('message', onMsg);
      worker.addEventListener('error', onErr);
      worker.postMessage({ id, code });
    });
  }

  private terminatePythonWorker(): void {
    this.pythonWorker?.terminate();
    this.pythonWorker = null;
    if (this.pythonWorkerIsBlob && this.pythonWorkerUrl) {
      URL.revokeObjectURL(this.pythonWorkerUrl);
    }
    this.pythonWorkerUrl = null;
    this.pythonWorkerIsBlob = false;
  }

  ngOnDestroy(): void {
    this.terminatePythonWorker();
  }
}
