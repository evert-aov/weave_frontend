import { Injectable, signal } from '@angular/core';
import type { DocType, Note } from '../models/note.model';

export interface LocalRecentItem {
  id: string;
  title: string;
  docType: DocType;
  fileName?: string;
  filePath?: string;
  sizeBytes?: number;
  space?: string;
  isFavorite?: boolean;
  updatedAt: string;
  source: 'disk' | 'created';
}

export interface NativePdfInfo {
  docId: string;
  numPages: number;
  widthPt: number;
  heightPt: number;
  rotationDeg: 0 | 90 | 180 | 270;
}

export interface LocalFileHandle {
  readonly name: string;
  getFile(): Promise<File>;
  createWritable(): Promise<{
    write(data: Blob): Promise<void>;
    close(): Promise<void>;
  }>;
  queryPermission?(descriptor?: { mode?: 'read' | 'readwrite' }): Promise<'granted' | 'denied' | 'prompt'>;
  requestPermission?(descriptor?: { mode?: 'read' | 'readwrite' }): Promise<'granted' | 'denied' | 'prompt'>;
}

export interface LocalFileEntry {
  noteId: string;
  docType: DocType;
  fileName: string;
  filePath?: string;
  fileHandle: LocalFileHandle | null;
  lastModified: number;
  dirty: boolean;
  bytes?: Uint8Array;
}

interface TauriInvokeOptions {
  headers?: Record<string, string>;
}

interface TauriWindow extends Window {
  __TAURI_INTERNALS__?: {
    invoke?: <T = unknown>(
      cmd: string,
      args?: Record<string, unknown> | Uint8Array | ArrayBuffer,
      options?: TauriInvokeOptions,
    ) => Promise<T>;
    transformCallback?: <T = unknown>(callback?: (response: T) => void, once?: boolean) => number;
  };
}

export interface PickedLocalFile {
  file: File;
  fileHandle: LocalFileHandle | null;
  filePath?: string;
  docType: DocType;
}

interface PickerWindow extends Window {
  showOpenFilePicker?: (options?: {
    multiple?: boolean;
    types?: { description?: string; accept: Record<string, string[]> }[];
  }) => Promise<LocalFileHandle[]>;
  showSaveFilePicker?: (options?: {
    suggestedName?: string;
    types?: { description?: string; accept: Record<string, string[]> }[];
  }) => Promise<LocalFileHandle>;
}

const TAURI_ACTIVE_FILE_KEY = 'weave_tauri_active_local_file';
const TAURI_LOCAL_MODE_KEY = 'weave_tauri_local_mode';
const LOCAL_RECENT_ITEMS_KEY = 'weave_local_recent_v1';
const LOCAL_NOTE_SNAPSHOT_PREFIX = 'weave_local_note_';
const MAX_LOCAL_RECENT_ITEMS = 30;
const MAX_LOCAL_SNAPSHOT_BYTES = 512 * 1024;

/**
 * Registro central en memoria de archivos locales (.docx / .xlsx / .pdf) abiertos sin persistencia en BD,
 * junto con historial reciente persistente en localStorage para el espacio de trabajo local.
 */
@Injectable({ providedIn: 'root' })
export class LocalFileRegistryService {
  private readonly entries = new Map<string, LocalFileEntry>();
  readonly recentItems = signal<LocalRecentItem[]>(this.loadRecentItems());

  register(entry: LocalFileEntry): void {
    this.entries.set(entry.noteId, entry);
    if (this.isTauri() && entry.filePath) {
      this.setRememberedLocalFilePath(entry.filePath);
      this.setLocalMode(true);
    }
  }

  get(noteId: string): LocalFileEntry | null {
    return this.entries.get(noteId) ?? null;
  }

  findNoteIdByPath(filePath: string): string | null {
    if (!filePath) return null;
    for (const entry of this.entries.values()) {
      if (entry.filePath === filePath) return entry.noteId;
    }
    return null;
  }

  markDirty(noteId: string, dirty = true): void {
    const entry = this.entries.get(noteId);
    if (entry) entry.dirty = dirty;
  }

  remove(noteId: string): void {
    const existing = this.entries.get(noteId);
    this.entries.delete(noteId);
    if (this.isTauri() && existing?.filePath && this.getRememberedLocalFilePath() === existing.filePath) {
      this.setRememberedLocalFilePath(null);
    }
  }

  setLocalMode(enabled: boolean): void {
    try {
      if (enabled) sessionStorage.setItem(TAURI_LOCAL_MODE_KEY, '1');
      else sessionStorage.removeItem(TAURI_LOCAL_MODE_KEY);
    } catch {
      /* Storage can be disabled. */
    }
  }

  isLocalModeEnabled(): boolean {
    if (!this.isTauri()) return false;
    try {
      return sessionStorage.getItem(TAURI_LOCAL_MODE_KEY) === '1' || !!sessionStorage.getItem(TAURI_ACTIVE_FILE_KEY);
    } catch {
      return false;
    }
  }

  getRememberedLocalFilePath(): string | null {
    if (!this.isTauri()) return null;
    try {
      return sessionStorage.getItem(TAURI_ACTIVE_FILE_KEY);
    } catch {
      return null;
    }
  }

  private setRememberedLocalFilePath(path: string | null): void {
    try {
      if (path) sessionStorage.setItem(TAURI_ACTIVE_FILE_KEY, path);
      else sessionStorage.removeItem(TAURI_ACTIVE_FILE_KEY);
    } catch {
      /* Storage can be disabled. */
    }
  }

  detectDocType(fileName: string): DocType | null {
    if (/\.(docx?|md|txt|html?)$/i.test(fileName)) return 'doc';
    if (/\.(xlsx|csv)$/i.test(fileName)) return 'sheet';
    if (/\.pdf$/i.test(fileName)) return 'pdf';
    if (/\.tex$/i.test(fileName)) return 'latex';
    if (/(\.weave\.json|\.json)$/i.test(fileName)) return 'block';
    return null;
  }

  isTauri(): boolean {
    return (
      typeof window !== 'undefined' &&
      typeof (window as TauriWindow).__TAURI_INTERNALS__?.invoke === 'function'
    );
  }

  private async tauriInvoke<T>(
    cmd: string,
    args?: Record<string, unknown> | Uint8Array | ArrayBuffer,
    options?: TauriInvokeOptions,
  ): Promise<T> {
    const invoke = (window as TauriWindow).__TAURI_INTERNALS__?.invoke;
    if (typeof invoke !== 'function') {
      throw new Error('Tauri runtime no disponible.');
    }
    return invoke<T>(cmd, args, options);
  }

  private cachedLaunchFilePromise: Promise<string | null> | null = null;
  private consumedLaunchFile = false;

  async peekLaunchFilePath(): Promise<string | null> {
    if (!this.isTauri() || this.consumedLaunchFile) return null;
    if (!this.cachedLaunchFilePromise) {
      this.cachedLaunchFilePromise = this.tauriInvoke<string | null>('get_launch_file')
        .then((p) => (p && typeof p === 'string' ? p : null))
        .catch(() => null);
    }
    return this.cachedLaunchFilePromise;
  }

  async getLaunchFilePath(): Promise<string | null> {
    const path = await this.peekLaunchFilePath();
    this.consumedLaunchFile = true;
    return path;
  }

  async listenOpenLocalFile(callback: (filePath: string) => void): Promise<() => void> {
    if (!this.isTauri()) return () => undefined;
    const internals = (window as TauriWindow).__TAURI_INTERNALS__;
    if (typeof internals?.transformCallback !== 'function') {
      return () => undefined;
    }
    const handlerId = internals.transformCallback<{ payload?: unknown }>((event) => {
      if (typeof event?.payload === 'string' && event.payload) {
        callback(event.payload);
      }
    });
    const eventId = await this.tauriInvoke<number>('plugin:event|listen', {
      event: 'open-local-file',
      target: { kind: 'Any' },
      handler: handlerId,
    });
    return () => {
      void this.tauriInvoke('plugin:event|unlisten', {
        event: 'open-local-file',
        eventId,
      }).catch(() => undefined);
    };
  }

  async getLocalFileSize(path: string): Promise<number> {
    if (!this.isTauri() || !path) return 0;
    return this.tauriInvoke<number>('get_local_file_size', { path });
  }

  async readFileRange(path: string, offset: number, length: number): Promise<Uint8Array> {
    if (!this.isTauri() || !path) return new Uint8Array(0);
    const raw = await this.tauriInvoke<ArrayBuffer | Uint8Array | number[]>('read_local_file_range', {
      path,
      offset,
      length,
    });
    return raw instanceof Uint8Array
      ? raw
      : raw instanceof ArrayBuffer
        ? new Uint8Array(raw)
        : new Uint8Array(raw);
  }

  async openNativePdf(path: string): Promise<NativePdfInfo | null> {
    if (!this.isTauri() || !path) return null;
    try {
      return await this.tauriInvoke<NativePdfInfo>('native_pdf_open', { path });
    } catch {
      return null;
    }
  }

  async closeNativePdf(docId: string | null | undefined): Promise<void> {
    if (!this.isTauri() || !docId) return;
    await this.tauriInvoke<void>('native_pdf_close', { docId }).catch(() => undefined);
  }

  async evictNativePdfOutside(docId: string | null | undefined, minPage: number, maxPage: number): Promise<void> {
    if (!this.isTauri() || !docId) return;
    await this.tauriInvoke<void>('native_pdf_evict_outside', {
      docId,
      minPage: Math.max(0, minPage),
      maxPage: Math.max(0, maxPage),
    }).catch(() => undefined);
  }

  async prefetchNativePdf(docId: string | null | undefined, pages: number[], dpi: number): Promise<void> {
    if (!this.isTauri() || !docId || !pages.length) return;
    await this.tauriInvoke<void>('native_pdf_prefetch', {
      docId,
      pages,
      dpi: Math.max(36, Math.min(180, Math.round(dpi))),
    }).catch(() => undefined);
  }

  getNativePdfPageUrl(
    docId: string,
    pageIndex: number,
    options?: { dpi?: number; scale?: number; fmt?: 'jpeg' | 'png' },
  ): string {
    const params = new URLSearchParams({
      doc: docId,
      page: String(Math.max(0, pageIndex)),
      fmt: options?.fmt ?? 'jpeg',
    });
    if (options?.scale && options.scale > 0) {
      params.set('scale', String(Math.round(options.scale)));
    } else {
      params.set('dpi', String(Math.round(options?.dpi ?? 110)));
    }
    return `weavepdf://localhost/page?${params.toString()}`;
  }

  async readFileFromPath(
    path: string,
    options?: { skipPdfBytes?: boolean },
  ): Promise<{ file: File; docType: DocType; fileName: string } | null> {
    if (!this.isTauri() || !path) return null;
    const docType = this.detectDocType(path);
    if (!docType) return null;
    const fileName =
      path.split(/[/\\]/).pop() ||
      (docType === 'doc' ? 'documento.docx' : docType === 'sheet' ? 'libro.xlsx' : docType === 'pdf' ? 'documento.pdf' : docType === 'latex' ? 'documento.tex' : 'documento.weave.json');
    if (docType === 'pdf' && options?.skipPdfBytes) {
      const placeholder = new File([], fileName, { type: 'application/pdf', lastModified: Date.now() });
      return { file: placeholder, docType, fileName };
    }
    const raw = await this.tauriInvoke<ArrayBuffer | Uint8Array | number[]>('read_local_file', { path });
    const bytes = raw instanceof Uint8Array ? raw : raw instanceof ArrayBuffer ? new Uint8Array(raw) : new Uint8Array(raw);
    const mime =
      docType === 'doc'
        ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
        : docType === 'sheet'
          ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
          : docType === 'pdf'
            ? 'application/pdf'
            : docType === 'latex'
              ? 'text/x-tex'
              : 'application/json';
    const file = new File([bytes as BlobPart], fileName, { type: mime, lastModified: Date.now() });
    return { file, docType, fileName };
  }

  async pickOfficeFile(allowWriteHandle: boolean): Promise<PickedLocalFile | null> {
    if (typeof window === 'undefined') return null;
    if (this.isTauri()) {
      const pickedPath = await this.tauriInvoke<string | null>('pick_local_file', {});
      if (!pickedPath) return null;
      const loaded = await this.readFileFromPath(pickedPath, { skipPdfBytes: allowWriteHandle });
      if (!loaded) return null;
      return {
        file: loaded.file,
        fileHandle: null,
        filePath: pickedPath,
        docType: loaded.docType,
      };
    }
    const picker = allowWriteHandle ? (window as PickerWindow).showOpenFilePicker : undefined;
    if (typeof picker === 'function') {
      try {
        const handles = await picker({
          multiple: false,
          types: [
            {
              description: 'Documentos Weave (.docx, .xlsx, .pdf, .tex, .weave.json)',
              accept: {
                'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['.docx'],
                'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx'],
                'application/pdf': ['.pdf'],
                'text/x-tex': ['.tex'],
                'application/json': ['.weave.json', '.json'],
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
        const docType = this.detectDocType(file.name || handle.name);
        if (!docType) return null;
        return { file, fileHandle: handle, docType };
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return null;
        throw err;
      }
    }

    return this.pickViaInputFallback();
  }

  private pickViaInputFallback(): Promise<PickedLocalFile | null> {
    if (typeof document === 'undefined') return Promise.resolve(null);
    return new Promise((resolve) => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept =
        '.docx,.xlsx,.pdf,.tex,.json,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/pdf,text/x-tex,application/json';
      let settled = false;
      const cleanup = () => input.remove();
      input.addEventListener('change', () => {
        if (settled) return;
        settled = true;
        const file = input.files?.[0] ?? null;
        cleanup();
        if (!file) {
          resolve(null);
          return;
        }
        const docType = this.detectDocType(file.name);
        resolve(docType ? { file, fileHandle: null, docType } : null);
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

  private async streamBytesToTauriFile(filePath: string, bytes: Uint8Array): Promise<void> {
    const CHUNK_SIZE = 2 * 1024 * 1024;
    const writeId = await this.tauriInvoke<string>('write_local_file_begin', { path: filePath });
    try {
      for (let offset = 0; offset < bytes.byteLength; offset += CHUNK_SIZE) {
        const end = Math.min(offset + CHUNK_SIZE, bytes.byteLength);
        const chunk = bytes.subarray(offset, end);
        await this.tauriInvoke<void>('write_local_file_chunk', chunk, {
          headers: { 'x-write-id': writeId },
        });
      }
      await this.tauriInvoke<void>('write_local_file_commit', { writeId });
    } catch (err) {
      await this.tauriInvoke<void>('write_local_file_abort', { writeId }).catch(() => undefined);
      throw err;
    }
  }

  private async streamBlobToTauriFile(filePath: string, blob: Blob): Promise<void> {
    const CHUNK_SIZE = 2 * 1024 * 1024;
    const writeId = await this.tauriInvoke<string>('write_local_file_begin', { path: filePath });
    try {
      for (let offset = 0; offset < blob.size; offset += CHUNK_SIZE) {
        const end = Math.min(offset + CHUNK_SIZE, blob.size);
        const chunk = new Uint8Array(await blob.slice(offset, end).arrayBuffer());
        await this.tauriInvoke<void>('write_local_file_chunk', chunk, {
          headers: { 'x-write-id': writeId },
        });
      }
      await this.tauriInvoke<void>('write_local_file_commit', { writeId });
    } catch (err) {
      await this.tauriInvoke<void>('write_local_file_abort', { writeId }).catch(() => undefined);
      throw err;
    }
  }

  private getSavePickerTypes(docType: DocType): { description: string; accept: Record<string, string[]> }[] {
    switch (docType) {
      case 'doc':
        return [{ description: 'Documento Word (.docx)', accept: { 'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['.docx'] } }];
      case 'sheet':
        return [{ description: 'Libro de Excel (.xlsx)', accept: { 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx'] } }];
      case 'pdf':
        return [{ description: 'Documento PDF (.pdf)', accept: { 'application/pdf': ['.pdf'] } }];
      case 'latex':
        return [{ description: 'Documento LaTeX (.tex)', accept: { 'text/x-tex': ['.tex'] } }];
      default:
        return [{ description: 'Documento Weave (.weave.json)', accept: { 'application/json': ['.weave.json', '.json'] } }];
    }
  }

  async pickSaveDestination(
    defaultName: string,
    docType: DocType,
  ): Promise<{ filePath?: string; fileHandle?: LocalFileHandle | null; fileName: string } | null> {
    if (typeof window === 'undefined') return null;
    if (this.isTauri()) {
      const pickedPath = await this.tauriInvoke<string | null>('pick_save_file', {
        defaultName,
        kind: docType,
      });
      if (!pickedPath) return null;
      const fileName = pickedPath.split(/[/\\]/).pop() || defaultName;
      return { filePath: pickedPath, fileHandle: null, fileName };
    }
    const savePicker = (window as PickerWindow).showSaveFilePicker;
    if (typeof savePicker === 'function') {
      try {
        const handle = await savePicker({
          suggestedName: defaultName,
          types: this.getSavePickerTypes(docType),
        });
        return { fileHandle: handle, fileName: handle.name || defaultName };
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return null;
        return { fileHandle: null, fileName: defaultName };
      }
    }
    return { fileHandle: null, fileName: defaultName };
  }

  async writeLocalBytes(
    noteId: string,
    bytes: Uint8Array,
    mime = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  ): Promise<{ mode: 'overwritten' | 'fallback' | 'cancelled'; lastModified: number }> {
    const entry = this.entries.get(noteId);
    if (!entry) {
      throw new Error('No hay archivo local asociado.');
    }
    if (entry.filePath && this.isTauri()) {
      await this.streamBytesToTauriFile(entry.filePath, bytes);
      const now = Date.now();
      entry.lastModified = now;
      entry.dirty = false;
      this.upsertRecent({
        id: noteId,
        title: entry.fileName.replace(/\.[^.]+$/, '') || entry.fileName,
        docType: entry.docType,
        fileName: entry.fileName,
        filePath: entry.filePath,
        sizeBytes: bytes.byteLength,
        updatedAt: new Date(now).toISOString(),
        source: 'disk',
      });
      return { mode: 'overwritten', lastModified: now };
    }
    return this.writeLocalBlob(noteId, new Blob([bytes as unknown as BlobPart], { type: mime }));
  }

  async writeLocalBlob(noteId: string, blob: Blob): Promise<{ mode: 'overwritten' | 'fallback' | 'cancelled'; lastModified: number }> {
    const entry = this.entries.get(noteId);
    if (!entry) {
      throw new Error('No hay archivo local asociado.');
    }
    if (!entry.filePath && !entry.fileHandle) {
      const dest = await this.pickSaveDestination(entry.fileName, entry.docType);
      if (!dest) {
        return { mode: 'cancelled', lastModified: entry.lastModified };
      }
      entry.fileName = dest.fileName;
      if (dest.filePath) {
        entry.filePath = dest.filePath;
        this.setRememberedLocalFilePath(dest.filePath);
        this.setLocalMode(true);
      }
      if (dest.fileHandle) {
        entry.fileHandle = dest.fileHandle;
      }
    }
    if (entry.filePath && this.isTauri()) {
      await this.streamBlobToTauriFile(entry.filePath, blob);
      const now = Date.now();
      entry.lastModified = now;
      entry.dirty = false;
      this.upsertRecent({
        id: noteId,
        title: entry.fileName.replace(/\.[^.]+$/, '') || entry.fileName,
        docType: entry.docType,
        fileName: entry.fileName,
        filePath: entry.filePath,
        sizeBytes: blob.size,
        updatedAt: new Date(now).toISOString(),
        source: 'disk',
      });
      return { mode: 'overwritten', lastModified: now };
    }
    const handle = entry.fileHandle;
    if (!handle) {
      this.downloadFallbackCopy(blob, entry.fileName);
      entry.dirty = false;
      return { mode: 'fallback', lastModified: Date.now() };
    }

    if (handle.queryPermission && handle.requestPermission) {
      let perm = await handle.queryPermission({ mode: 'readwrite' });
      if (perm !== 'granted') {
        perm = await handle.requestPermission({ mode: 'readwrite' });
      }
      if (perm !== 'granted') {
        this.downloadFallbackCopy(blob, entry.fileName);
        entry.dirty = false;
        return { mode: 'fallback', lastModified: Date.now() };
      }
    }

    const current = await handle.getFile();
    if (
      entry.lastModified > 0 &&
      current.lastModified !== entry.lastModified &&
      typeof window !== 'undefined' &&
      typeof window.confirm === 'function'
    ) {
      const proceed = window.confirm(
        `El archivo "${entry.fileName}" fue modificado externamente. ¿Deseas sobreescribirlo de todas formas?`,
      );
      if (!proceed) {
        this.downloadFallbackCopy(blob, entry.fileName);
        entry.dirty = false;
        return { mode: 'fallback', lastModified: current.lastModified };
      }
    }

    const writable = await handle.createWritable();
    await writable.write(blob);
    await writable.close();
    const updated = await handle.getFile();
    entry.lastModified = updated.lastModified;
    entry.dirty = false;
    return { mode: 'overwritten', lastModified: updated.lastModified };
  }

  downloadFallbackCopy(blob: Blob, fileName: string): void {
    if (typeof document === 'undefined' || typeof URL === 'undefined') return;
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  // --- Historial reciente y borradores locales persistentes (localStorage) ---

  private loadRecentItems(): LocalRecentItem[] {
    if (typeof localStorage === 'undefined') return [];
    try {
      const raw = localStorage.getItem(LOCAL_RECENT_ITEMS_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed
        .filter((item): item is LocalRecentItem => Boolean(item && typeof item.id === 'string' && typeof item.title === 'string'))
        .sort((a, b) => new Date(b.updatedAt || 0).getTime() - new Date(a.updatedAt || 0).getTime())
        .slice(0, MAX_LOCAL_RECENT_ITEMS);
    } catch {
      return [];
    }
  }

  private persistRecentItems(items: LocalRecentItem[]): void {
    const trimmed = items.slice(0, MAX_LOCAL_RECENT_ITEMS);
    this.recentItems.set(trimmed);
    if (typeof localStorage === 'undefined') return;
    try {
      localStorage.setItem(LOCAL_RECENT_ITEMS_KEY, JSON.stringify(trimmed));
    } catch {
      // Ignora si el almacenamiento está lleno o deshabilitado.
    }
  }

  upsertRecent(item: LocalRecentItem): void {
    const current = this.recentItems();
    const existing = item.filePath
      ? current.find((entry) => entry.filePath === item.filePath || entry.id === item.id)
      : current.find((entry) => entry.id === item.id);

    const merged: LocalRecentItem = {
      ...existing,
      ...item,
      id: existing?.filePath && item.filePath && existing.filePath === item.filePath ? existing.id : item.id,
      isFavorite: item.isFavorite ?? existing?.isFavorite ?? false,
      sizeBytes: item.sizeBytes ?? existing?.sizeBytes,
      updatedAt: item.updatedAt || new Date().toISOString(),
    };

    const next = [
      merged,
      ...current.filter((entry) => entry.id !== merged.id && (!merged.filePath || entry.filePath !== merged.filePath)),
    ].sort((a, b) => new Date(b.updatedAt || 0).getTime() - new Date(a.updatedAt || 0).getTime());

    this.persistRecentItems(next);
  }

  getRecent(id: string): LocalRecentItem | null {
    return this.recentItems().find((entry) => entry.id === id) ?? null;
  }

  findRecentByPath(filePath: string): LocalRecentItem | null {
    if (!filePath) return null;
    return this.recentItems().find((entry) => entry.filePath === filePath) ?? null;
  }

  toggleRecentFavorite(id: string): boolean {
    let nextValue = false;
    const next = this.recentItems().map((entry) => {
      if (entry.id !== id) return entry;
      nextValue = !Boolean(entry.isFavorite);
      return { ...entry, isFavorite: nextValue };
    });
    this.persistRecentItems(next);
    return nextValue;
  }

  removeRecent(id: string): void {
    const next = this.recentItems().filter((entry) => entry.id !== id);
    this.persistRecentItems(next);
    this.removeLocalNoteSnapshot(id);
  }

  saveLocalNoteSnapshot(note: Note): number | undefined {
    if (typeof localStorage === 'undefined' || !note?._id?.startsWith('local-')) return undefined;
    try {
      const sanitizedDocData =
        note.docData && typeof note.docData === 'object' && 'pdfBase64' in note.docData
          ? { ...note.docData, pdfBase64: undefined }
          : note.docData;
      const payload = JSON.stringify({ ...note, docData: sanitizedDocData });
      const sizeBytes = new Blob([payload]).size;
      if (sizeBytes <= MAX_LOCAL_SNAPSHOT_BYTES) {
        localStorage.setItem(`${LOCAL_NOTE_SNAPSHOT_PREFIX}${note._id}`, payload);
      }
      return sizeBytes;
    } catch {
      return undefined;
    }
  }

  loadLocalNoteSnapshot(id: string): Note | null {
    if (typeof localStorage === 'undefined' || !id) return null;
    try {
      const raw = localStorage.getItem(`${LOCAL_NOTE_SNAPSHOT_PREFIX}${id}`);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as Note;
      return parsed && parsed._id ? parsed : null;
    } catch {
      return null;
    }
  }

  removeLocalNoteSnapshot(id: string): void {
    if (typeof localStorage === 'undefined' || !id) return;
    try {
      localStorage.removeItem(`${LOCAL_NOTE_SNAPSHOT_PREFIX}${id}`);
    } catch {
      // Ignorar errores de almacenamiento.
    }
  }
}
