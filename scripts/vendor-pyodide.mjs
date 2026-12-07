/** Vendoriza el runtime local de Pyodide en public/vendor/pyodide/ para ejecución Python offline y compatible con CSP 'self'. */
import { mkdtemp, cp, rm, mkdir, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const PYODIDE_VERSION = '0.29.5';
const RUNTIME_FILES = [
  'pyodide.js',
  'pyodide.mjs',
  'pyodide.asm.js',
  'pyodide.asm.wasm',
  'python_stdlib.zip',
  'pyodide-lock.json',
  'package.json',
  'README.md',
];

const root = fileURLToPath(new URL('../', import.meta.url));
const outdir = resolve(root, 'public/vendor/pyodide');
const dir = await mkdtemp(join(tmpdir(), 'weave-pyodide-'));

try {
  const pack = spawnSync('npm', ['pack', `pyodide@${PYODIDE_VERSION}`, '--pack-destination', dir], {
    cwd: dir,
    encoding: 'utf8',
  });
  if (pack.status !== 0) {
    throw new Error(`No se pudo descargar pyodide@${PYODIDE_VERSION}: ${pack.stderr || pack.stdout}`);
  }

  const tgzName = pack.stdout.trim().split('\n').pop();
  const extract = spawnSync('tar', ['-xzf', join(dir, tgzName), '-C', dir], { encoding: 'utf8' });
  if (extract.status !== 0) {
    throw new Error(`No se pudo extraer ${tgzName}: ${extract.stderr || extract.stdout}`);
  }

  await mkdir(outdir, { recursive: true });
  const pkgDir = join(dir, 'package');
  for (const file of RUNTIME_FILES) {
    const src = join(pkgDir, file);
    try {
      await stat(src);
      await cp(src, join(outdir, file));
    } catch {
      throw new Error(`Falta el archivo esperado de Pyodide: ${file}`);
    }
  }

  console.log(`Pyodide ${PYODIDE_VERSION} disponible localmente en public/vendor/pyodide.`);
} finally {
  await rm(dir, { recursive: true, force: true });
}
