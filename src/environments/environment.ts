/**
 * Configuración del entorno para Weave Frontend (Web y Tauri Desktop).
 */
const DEFAULT_LOCAL_SERVER = 'http://127.0.0.1:5001';

/**
 * Allowlist explícita de orígenes permitidos para Tauri (S-04, S-05):
 * - Solo 127.0.0.1:5001 en local (evita squatting IPv6 en localhost/[::1]).
 * - Solo orígenes HTTPS explícitos de producción (evita redirección a servidores arbitrarios).
 */
export const ALLOWED_TAURI_SERVER_ORIGINS = new Set([
  'http://127.0.0.1:5001',
  'https://weavebackend-production-9161f381.up.railway.app',
  'https://weave-backend-dc2s.onrender.com',
]);

const isTauriRuntime =
  typeof window !== 'undefined' &&
  Boolean((window as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__);

export function resolveTauriServerBase(rawOverride?: string | null): string {
  const raw =
    rawOverride !== undefined
      ? rawOverride?.trim()
      : typeof localStorage !== 'undefined'
        ? localStorage.getItem('weave_server_url')?.trim()
        : '';
  if (!raw) return DEFAULT_LOCAL_SERVER;

  try {
    const parsed = new URL(raw);
    if (parsed.username || parsed.password) {
      return DEFAULT_LOCAL_SERVER;
    }
    if (!ALLOWED_TAURI_SERVER_ORIGINS.has(parsed.origin)) {
      return DEFAULT_LOCAL_SERVER;
    }
    return parsed.origin;
  } catch {
    return DEFAULT_LOCAL_SERVER;
  }
}

const tauriServerBase = isTauriRuntime ? resolveTauriServerBase() : '';

export const environment = {
  production: true,
  serverBaseUrl: isTauriRuntime ? tauriServerBase : '',
  apiUrl: isTauriRuntime ? `${tauriServerBase}/api` : '/api',
};
