/**
 * Configuración del entorno para Weave Frontend (Web y Tauri Desktop).
 */
const isTauriRuntime =
  typeof window !== 'undefined' &&
  Boolean((window as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__);

const tauriServerBase =
  typeof localStorage !== 'undefined' && localStorage.getItem('weave_server_url')
    ? localStorage.getItem('weave_server_url')!.replace(/\/+$/, '')
    : 'http://127.0.0.1:5001';

export const environment = {
  production: true,
  serverBaseUrl: isTauriRuntime ? tauriServerBase : '',
  apiUrl: isTauriRuntime ? `${tauriServerBase}/api` : '/api',
};
