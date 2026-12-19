export interface LocalDocxFileHandle {
  readonly name: string;
  getFile(): Promise<File>;
  createWritable(): Promise<{
    write(data: Blob): Promise<void>;
    close(): Promise<void>;
  }>;
  queryPermission?(descriptor?: { mode?: 'read' | 'readwrite' }): Promise<'granted' | 'denied' | 'prompt'>;
  requestPermission?(descriptor?: { mode?: 'read' | 'readwrite' }): Promise<'granted' | 'denied' | 'prompt'>;
}

export interface LocalDocxFile {
  fileName: string;
  filePath?: string;
  fileHandle: LocalDocxFileHandle | null;
  lastModified: number;
  dirty: boolean;
}

export interface LocalDocxPickResult {
  localFile: LocalDocxFile;
  file: File;
}

export interface LocalDocxWriteResult {
  mode: 'overwritten' | 'fallback';
  lastModified: number;
}

interface PickerWindow extends Window {
  showOpenFilePicker?: (options?: {
    multiple?: boolean;
    types?: { description?: string; accept: Record<string, string[]> }[];
  }) => Promise<LocalDocxFileHandle[]>;
  __TAURI_INTERNALS__?: {
    invoke?: <T = unknown>(
      cmd: string,
      args?: Record<string, unknown> | Uint8Array | ArrayBuffer,
      options?: { headers?: Record<string, string> },
    ) => Promise<T>;
  };
}

/**
 * Controlador de sesión para abrir, leer y sobreescribir archivos `.docx` locales
 * mediante File System Access API (con fallback de descarga) sin persistir en BD.
 */
export class LocalDocxSessionController {
  isFileSystemAccessSupported(): boolean {
    return typeof window !== 'undefined' && typeof (window as PickerWindow).showOpenFilePicker === 'function';
  }

  async pickLocalFile(): Promise<LocalDocxPickResult | null> {
    if (typeof window === 'undefined') return null;
    const tauriInvoke = (window as PickerWindow).__TAURI_INTERNALS__?.invoke;
    if (typeof tauriInvoke === 'function') {
      const pickedPath = await tauriInvoke<string | null>('pick_local_file', { kind: 'doc' });
      if (!pickedPath) return null;
      const raw = await tauriInvoke<ArrayBuffer | Uint8Array | number[]>('read_local_file', { path: pickedPath });
      const bytes = raw instanceof Uint8Array ? raw : raw instanceof ArrayBuffer ? new Uint8Array(raw) : new Uint8Array(raw);
      const fileName = pickedPath.split(/[/\\]/).pop() || 'documento.docx';
      const file = new File([bytes as BlobPart], fileName, {
        type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        lastModified: Date.now(),
      });
      return {
        file,
        localFile: {
          fileName,
          filePath: pickedPath,
          fileHandle: null,
          lastModified: file.lastModified,
          dirty: false,
        },
      };
    }
    const picker = (window as PickerWindow).showOpenFilePicker;
    if (typeof picker === 'function') {
      try {
        const handles = await picker({
          multiple: false,
          types: [
            {
              description: 'Documentos Word (.docx)',
              accept: {
                'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['.docx'],
              },
            },
          ],
        });
        const handle = handles?.[0];
        if (!handle) return null;
        if (handle.queryPermission && handle.requestPermission) {
          const perm = await handle.queryPermission({ mode: 'readwrite' });
          if (perm !== 'granted') {
            await handle.requestPermission({ mode: 'readwrite' });
          }
        }
        const file = await handle.getFile();
        return {
          file,
          localFile: {
            fileName: file.name || handle.name || 'documento.docx',
            fileHandle: handle,
            lastModified: file.lastModified,
            dirty: false,
          },
        };
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return null;
        throw err;
      }
    }

    return this.pickViaInputFallback();
  }

  private pickViaInputFallback(): Promise<LocalDocxPickResult | null> {
    if (typeof document === 'undefined') return Promise.resolve(null);
    return new Promise((resolve) => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = '.docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document';
      let settled = false;
      const cleanup = () => {
        input.remove();
      };
      input.addEventListener('change', () => {
        if (settled) return;
        settled = true;
        const file = input.files?.[0] ?? null;
        cleanup();
        if (!file) {
          resolve(null);
          return;
        }
        resolve({
          file,
          localFile: {
            fileName: file.name || 'documento.docx',
            fileHandle: null,
            lastModified: file.lastModified,
            dirty: false,
          },
        });
      });
      input.addEventListener('cancel', () => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(null);
      });
      input.click();
    });
  }

  private async streamBytesToTauri(
    tauriInvoke: NonNullable<NonNullable<PickerWindow['__TAURI_INTERNALS__']>['invoke']>,
    filePath: string,
    bytes: Uint8Array,
  ): Promise<void> {
    const CHUNK_SIZE = 2 * 1024 * 1024;
    const writeId = await tauriInvoke<string>('write_local_file_begin', { path: filePath });
    try {
      for (let offset = 0; offset < bytes.byteLength; offset += CHUNK_SIZE) {
        const end = Math.min(offset + CHUNK_SIZE, bytes.byteLength);
        await tauriInvoke<void>('write_local_file_chunk', bytes.subarray(offset, end), {
          headers: { 'x-write-id': writeId },
        });
      }
      await tauriInvoke<void>('write_local_file_commit', { writeId });
    } catch (err) {
      await tauriInvoke<void>('write_local_file_abort', { writeId }).catch(() => undefined);
      throw err;
    }
  }

  async writeLocalBytes(localFile: LocalDocxFile, bytes: Uint8Array): Promise<LocalDocxWriteResult> {
    const tauriInvoke = typeof window !== 'undefined' ? (window as PickerWindow).__TAURI_INTERNALS__?.invoke : undefined;
    if (localFile.filePath && typeof tauriInvoke === 'function') {
      await this.streamBytesToTauri(tauriInvoke, localFile.filePath, bytes);
      const now = Date.now();
      localFile.lastModified = now;
      localFile.dirty = false;
      return { mode: 'overwritten', lastModified: now };
    }
    const blob = new Blob([bytes as unknown as BlobPart], {
      type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    });
    return this.writeLocalBlob(localFile, blob);
  }

  async writeLocalBlob(localFile: LocalDocxFile, blob: Blob): Promise<LocalDocxWriteResult> {
    const tauriInvoke = typeof window !== 'undefined' ? (window as PickerWindow).__TAURI_INTERNALS__?.invoke : undefined;
    if (localFile.filePath && typeof tauriInvoke === 'function') {
      const CHUNK_SIZE = 2 * 1024 * 1024;
      const writeId = await tauriInvoke<string>('write_local_file_begin', { path: localFile.filePath });
      try {
        for (let offset = 0; offset < blob.size; offset += CHUNK_SIZE) {
          const end = Math.min(offset + CHUNK_SIZE, blob.size);
          const chunk = new Uint8Array(await blob.slice(offset, end).arrayBuffer());
          await tauriInvoke<void>('write_local_file_chunk', chunk, {
            headers: { 'x-write-id': writeId },
          });
        }
        await tauriInvoke<void>('write_local_file_commit', { writeId });
      } catch (err) {
        await tauriInvoke<void>('write_local_file_abort', { writeId }).catch(() => undefined);
        throw err;
      }
      const now = Date.now();
      localFile.lastModified = now;
      localFile.dirty = false;
      return { mode: 'overwritten', lastModified: now };
    }
    const handle = localFile.fileHandle;
    if (!handle) {
      this.downloadFallbackCopy(blob, localFile.fileName);
      localFile.dirty = false;
      return { mode: 'fallback', lastModified: Date.now() };
    }

    if (handle.queryPermission && handle.requestPermission) {
      let perm = await handle.queryPermission({ mode: 'readwrite' });
      if (perm !== 'granted') {
        perm = await handle.requestPermission({ mode: 'readwrite' });
      }
      if (perm !== 'granted') {
        this.downloadFallbackCopy(blob, localFile.fileName);
        localFile.dirty = false;
        return { mode: 'fallback', lastModified: Date.now() };
      }
    }

    const currentFile = await handle.getFile();
    if (
      localFile.lastModified > 0 &&
      currentFile.lastModified !== localFile.lastModified &&
      typeof window !== 'undefined' &&
      typeof window.confirm === 'function'
    ) {
      const proceed = window.confirm(
        `El archivo "${localFile.fileName}" fue modificado externamente. ¿Deseas sobreescribirlo de todas formas?`,
      );
      if (!proceed) {
        this.downloadFallbackCopy(blob, localFile.fileName);
        localFile.dirty = false;
        return { mode: 'fallback', lastModified: currentFile.lastModified };
      }
    }

    const writable = await handle.createWritable();
    await writable.write(blob);
    await writable.close();
    const updatedFile = await handle.getFile();
    localFile.lastModified = updatedFile.lastModified;
    localFile.dirty = false;
    return { mode: 'overwritten', lastModified: updatedFile.lastModified };
  }

  downloadFallbackCopy(blob: Blob, fileName: string): void {
    if (typeof document === 'undefined' || typeof URL === 'undefined') return;
    const normalized = fileName.toLowerCase().endsWith('.docx') ? fileName : `${fileName}.docx`;
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = normalized;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }
}
