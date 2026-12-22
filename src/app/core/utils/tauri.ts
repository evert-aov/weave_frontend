/**
 * Utilidades compartidas para detectar e invocar comandos del runtime Tauri v2.
 */
export interface TauriInvokeOptions {
  headers?: Record<string, string>;
}

export interface TauriInternals {
  invoke?: <T = unknown>(
    cmd: string,
    args?: Record<string, unknown> | Uint8Array | ArrayBuffer,
    options?: TauriInvokeOptions,
  ) => Promise<T>;
  transformCallback?: <T = unknown>(callback?: (response: T) => void, once?: boolean) => number;
}

interface TauriWindow extends Window {
  __TAURI_INTERNALS__?: TauriInternals;
}

export function getTauriInternals(): TauriInternals | null {
  if (typeof window === 'undefined') return null;
  return (window as TauriWindow).__TAURI_INTERNALS__ ?? null;
}

export function isTauriRuntime(): boolean {
  return typeof getTauriInternals()?.invoke === 'function';
}

export function tauriInvoke<T>(
  cmd: string,
  args?: Record<string, unknown> | Uint8Array | ArrayBuffer,
  options?: TauriInvokeOptions,
): Promise<T> {
  const invoke = getTauriInternals()?.invoke;
  if (typeof invoke !== 'function') {
    return Promise.reject(new Error('Tauri runtime no disponible.'));
  }
  return invoke<T>(cmd, args, options);
}
