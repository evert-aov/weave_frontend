import { Injectable, OnDestroy } from '@angular/core';

export interface CodeExecutionResult {
  stdout: string;
  stderr: string;
  returnValue?: string;
  durationMs: number;
  timedOut?: boolean;
}

const EXECUTABLE_LANGUAGES = new Set(['javascript', 'typescript', 'python']);
const PYODIDE_INDEX_URL = 'https://cdn.jsdelivr.net/pyodide/v0.26.4/full/';
const PYODIDE_SCRIPT_URL = `${PYODIDE_INDEX_URL}pyodide.js`;

export function isExecutableLanguage(language: string): boolean {
  return EXECUTABLE_LANGUAGES.has((language || '').trim().toLowerCase());
}

/** Eliminación ligera de anotaciones TS comunes para ejecución directa en Worker JS. */
export function stripBasicTypeScriptTypes(source: string): string {
  return (source || '')
    .replace(/^\s*(?:export\s+)?interface\s+[A-Za-z_]\w*\s*\{[\s\S]*?\}\s*$/gm, '')
    .replace(/^\s*(?:export\s+)?type\s+[A-Za-z_]\w*\s*=[^;\n]+;?\s*$/gm, '')
    .replace(
      /\b(function\s+[A-Za-z_]\w*\s*\([^)]*\))\s*:\s*[A-Za-z0-9_<>\[\]|&\s]+(\s*\{)/g,
      '$1$2',
    )
    .replace(
      /(\b(?:const|let|var)\s+[A-Za-z_]\w*)\s*:\s*[A-Za-z0-9_<>\[\]|& ]+=/g,
      '$1 =',
    );
}

const JS_WORKER_SOURCE = `
self.onmessage = async (event) => {
  const { code } = event.data;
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
  const origWarn = console.warn;
  const origError = console.error;
  console.log = (...args) => logs.push(args.map(formatVal).join(' '));
  console.info = (...args) => logs.push(args.map(formatVal).join(' '));
  console.warn = (...args) => logs.push('[warn] ' + args.map(formatVal).join(' '));
  console.error = (...args) => errors.push(args.map(formatVal).join(' '));
  const started = performance.now();
  try {
    const AsyncFunction = Object.getPrototypeOf(async function(){}).constructor;
    const fn = new AsyncFunction(code);
    const result = await fn();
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
    console.warn = origWarn;
    console.error = origError;
  }
};
`;

const PYODIDE_WORKER_SOURCE = `
let pyodideReady = null;
async function ensurePyodide() {
  if (!pyodideReady) {
    importScripts('${PYODIDE_SCRIPT_URL}');
    pyodideReady = loadPyodide({ indexURL: '${PYODIDE_INDEX_URL}' });
  }
  return pyodideReady;
}
self.onmessage = async (event) => {
  const { id, code } = event.data;
  const started = performance.now();
  try {
    const py = await ensurePyodide();
    py.globals.set('__weave_user_code__', code);
    const payload = await py.runPythonAsync(\`
import sys, io, traceback
_buf_out = io.StringIO()
_buf_err = io.StringIO()
_old_out, _old_err = sys.stdout, sys.stderr
sys.stdout, sys.stderr = _buf_out, _buf_err
try:
    exec(compile(__weave_user_code__, "<block>", "exec"), {})
except Exception:
    traceback.print_exc(file=_buf_err)
finally:
    sys.stdout, sys.stderr = _old_out, _old_err
(_buf_out.getvalue(), _buf_err.getvalue())
\`);
    const out = payload.toJs();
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
      const blob = new Blob([JS_WORKER_SOURCE], { type: 'application/javascript' });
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
          durationMs: 8000,
          timedOut: true,
        });
      }, 8000);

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

      worker.postMessage({ code });
    });
  }

  private runPython(code: string): Promise<CodeExecutionResult> {
    return new Promise((resolve) => {
      if (!this.pythonWorker) {
        const blob = new Blob([PYODIDE_WORKER_SOURCE], { type: 'application/javascript' });
        this.pythonWorkerUrl = URL.createObjectURL(blob);
        this.pythonWorker = new Worker(this.pythonWorkerUrl);
      }

      const id = ++this.runSeq;
      const worker = this.pythonWorker;
      let settled = false;

      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        this.terminatePythonWorker();
        resolve({
          stdout: '',
          stderr: 'La ejecución Python (Pyodide) superó 25 s y se detuvo.',
          durationMs: 25000,
          timedOut: true,
        });
      }, 25_000);

      const onMsg = (event: MessageEvent<CodeExecutionResult & { id: number }>) => {
        if (event.data?.id !== id || settled) return;
        settled = true;
        clearTimeout(timer);
        worker.removeEventListener('message', onMsg);
        worker.removeEventListener('error', onErr);
        resolve({
          stdout: event.data.stdout,
          stderr: event.data.stderr,
          durationMs: event.data.durationMs,
        });
      };

      const onErr = (err: ErrorEvent) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        this.terminatePythonWorker();
        resolve({
          stdout: '',
          stderr: err?.message || 'No se pudo inicializar Pyodide.',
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
    if (this.pythonWorkerUrl) {
      URL.revokeObjectURL(this.pythonWorkerUrl);
      this.pythonWorkerUrl = null;
    }
  }

  ngOnDestroy(): void {
    this.terminatePythonWorker();
  }
}
