import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CodeRunnerService,
  buildJsWorkerSource,
  isExecutableLanguage,
  resolvePyodideWorkerUrl,
  stripBasicTypeScriptTypes,
} from './code-runner.service';

describe('CodeRunnerService', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('identifies executable languages and strips TypeScript annotations including function parameters', () => {
    expect(isExecutableLanguage('javascript')).toBe(true);
    expect(isExecutableLanguage('TypeScript')).toBe(true);
    expect(isExecutableLanguage('python')).toBe(true);
    expect(isExecutableLanguage('sql')).toBe(false);

    const stripped = stripBasicTypeScriptTypes(
      `interface User { name: string }\nconst x: number = 42;\nfunction greet(name: string, count: number = 1): string { return name + count; }`,
    );
    expect(stripped).not.toContain('interface User');
    expect(stripped).toContain('const x = 42;');
    expect(stripped).toContain('function greet(name, count = 1) { return name + count; }');
  });

  it('builds JS worker code without eval/AsyncFunction and resolves local same-origin Pyodide worker', () => {
    const source = buildJsWorkerSource('console.log(1 + 1);');
    expect(source).not.toContain('AsyncFunction');
    expect(source).not.toContain('new Function');
    expect(source).not.toContain('eval(');
    expect(source).toContain('console.log(1 + 1);');

    const workerUrl = resolvePyodideWorkerUrl();
    expect(workerUrl).toContain('vendor/pyodide/pyodide-worker.js');
    expect(workerUrl).not.toContain('cdn.jsdelivr.net');
  });

  it('runs Python against the local Pyodide worker URL without requiring CDN network access', async () => {
    const createdUrls: string[] = [];
    class FakeWorker {
      private listeners = new Map<string, Set<(event: any) => void>>();
      constructor(url: string) {
        createdUrls.push(String(url));
      }
      addEventListener(type: string, cb: (event: any) => void) {
        if (!this.listeners.has(type)) this.listeners.set(type, new Set());
        this.listeners.get(type)!.add(cb);
      }
      removeEventListener(type: string, cb: (event: any) => void) {
        this.listeners.get(type)?.delete(cb);
      }
      postMessage(payload: { id: number; code: string }) {
        queueMicrotask(() => {
          for (const cb of this.listeners.get('message') ?? []) {
            cb({ data: { id: payload.id, phase: 'running' } });
          }
          for (const cb of this.listeners.get('message') ?? []) {
            cb({
              data: {
                id: payload.id,
                stdout: payload.code.includes('print("Hello")') ? 'Hello\n' : '',
                stderr: '',
                durationMs: 4,
              },
            });
          }
        });
      }
      terminate() {}
    }

    vi.stubGlobal('Worker', FakeWorker as any);

    TestBed.configureTestingModule({});
    const runner = TestBed.inject(CodeRunnerService);

    const sqlResult = await runner.run('sql', 'SELECT 1;');
    expect(sqlResult.stderr).toContain('no admite ejecución');

    const pyResult = await runner.run('python', 'print("Hello")');
    expect(createdUrls[0]).toContain('vendor/pyodide/pyodide-worker.js');
    expect(pyResult.stderr).toBe('');
    expect(pyResult.stdout).toBe('Hello\n');
    expect(pyResult.durationMs).toBe(4);
  });
});
