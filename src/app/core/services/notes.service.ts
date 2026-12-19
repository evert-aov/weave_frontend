import { Injectable, signal, computed, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Observable, tap, catchError, of, Subject, debounceTime, groupBy, mergeMap, concatMap, map, EMPTY, takeUntil, defer, finalize, throwError, firstValueFrom } from 'rxjs';
import {
  DocType,
  KnowledgeGraphPayload,
  Note,
  NoteSearchResult,
  NoteStatus,
  NoteSummary,
  NoteVersionDetail,
  NoteVersionSummary,
  WorkspaceBackupPayload,
} from '../models/note.model';
import { Block, BlockType } from '../models/block.model';
import { DocumentTab } from '../models/tab.model';
import { DocumentHistoryService } from './document-history.service';
import { OfflineSyncService } from './offline-sync.service';
import { LocalFileRegistryService } from './local-file-registry.service';

import { environment } from '../../../environments/environment';

/**
 * Servicio de Gestión de Notas y Bloques.
 * Administra el documento activo, la lista de notas, pestañas abiertas en simultáneo,
 * el autoguardado y la sincronización con el backend.
 */
@Injectable({
  providedIn: 'root',
})
export class NotesService {
  private readonly documentHistory = inject(DocumentHistoryService);
  private readonly offlineSync = inject(OfflineSyncService);
  private readonly localFiles = inject(LocalFileRegistryService);
  private readonly http = inject(HttpClient);
  private readonly serverBaseUrl = environment.serverBaseUrl;
  private readonly apiUrl = `${environment.apiUrl}/notes`;
  private readonly assetsUrl = `${environment.apiUrl}/assets`;

  readonly notesList = signal<NoteSummary[]>([]);
  readonly trashList = signal<NoteSummary[]>([]);
  readonly currentNote = signal<Note | null>(null);
  readonly isLoadingNote = signal(false);
  readonly isLoadingList = signal(false);
  readonly noteLoadFailed = signal(false);
  private readonly loadedNotes = new Map<string, Note>();
  private noteLoadVersion = 0;
  private listLoadVersion = 0;
  readonly activeSpace = signal<string>('Research');
  readonly saveStatus = signal<'saved' | 'saving' | 'unsaved'>('saved');
  readonly isSidebarCollapsed = signal<boolean>(true);
  readonly isReadingMode = signal<boolean>(false);
  readonly documentWidthMode = signal<'notebook' | 'full'>('notebook');
  readonly documentZoom = signal<number>(1.0);
  readonly noteCacheRevision = signal<number>(0);

  /** Determina si el documento actual es un editor especializado (Word, Excel, Slide, Canvas) */
  readonly isSpecializedDoc = computed<boolean>(() => {
    const docType = this.currentNote()?.docType;
    return !!docType && ['doc', 'sheet', 'slide', 'canvas'].includes(docType);
  });

  // Gestión de pestañas simultáneas (Multi-tab)
  readonly openTabs = signal<DocumentTab[]>([]);

  readonly hasPreviousTab = computed<boolean>(() => {
    const currentId = this.currentNote()?._id;
    if (!currentId) return false;
    const tabs = this.openTabs();
    const idx = tabs.findIndex((t) => t.noteId === currentId);
    return idx > 0;
  });

  readonly hasNextTab = computed<boolean>(() => {
    const currentId = this.currentNote()?._id;
    if (!currentId) return false;
    const tabs = this.openTabs();
    const idx = tabs.findIndex((t) => t.noteId === currentId);
    return idx >= 0 && idx < tabs.length - 1;
  });

  /**
   * Alterna entre el modo edición y el modo lectura inmersivo.
   */
  toggleReadingMode(): void {
    this.isReadingMode.update((v) => !v);
  }

  /**
   * Cambia entre el modo cuaderno centrado y vista extendida a pantalla completa.
   */
  setDocumentWidthMode(mode: 'notebook' | 'full'): void {
    this.documentWidthMode.set(mode);
    const note = this.currentNote();
    if (!note || (note.docType && note.docType !== 'block')) return;
    const prevMode = note.docData?.widthMode === 'full' ? 'full' : 'notebook';
    if (prevMode === mode) return;
    this.updateDocData({ ...(note.docData || {}), widthMode: mode }, note._id);
  }

  toggleDocumentWidthMode(): void {
    this.setDocumentWidthMode(this.documentWidthMode() === 'notebook' ? 'full' : 'notebook');
  }

  /**
   * Alterna la visibilidad de la barra lateral de navegación.
   */
  toggleSidebar(): void {
    this.isSidebarCollapsed.update((v) => !v);
  }

  zoomIn(): void {
    const next = Math.min(Math.round((this.documentZoom() + 0.1) * 10) / 10, 2.0);
    this.documentZoom.set(next);
  }

  zoomOut(): void {
    const next = Math.max(Math.round((this.documentZoom() - 0.1) * 10) / 10, 0.5);
    this.documentZoom.set(next);
  }

  resetZoom(): void {
    this.documentZoom.set(1.0);
  }

  private readonly autoSaveSubject = new Subject<{ note: Note; session: number }>();
  private readonly stopAutoSave = new Subject<void>();
  private saveSession = 0;
  private readonly savedPayloads = new Map<string, string>();
  private readonly pendingSaveIds = new Set<string>();

  constructor() {
    this.offlineSync.registerFlushHandler(async (entry) => {
      const updated = await firstValueFrom(
        this.http.put<Note>(`${this.apiUrl}/${entry.noteId}`, entry.payload),
      );
      this.savedPayloads.set(updated._id, this.getNotePayload(updated));
      this.pendingSaveIds.delete(updated._id);
      if (this.loadedNotes.has(updated._id)) {
        this.loadedNotes.set(updated._id, updated);
      }
      if (this.currentNote()?._id === updated._id) this.currentNote.set(updated);
      this.notesList.update((list) =>
        list.map((n) => (n._id === updated._id ? this.summarize(updated) : n)),
      );
      this.saveStatus.set(this.pendingSaveIds.size ? 'unsaved' : 'saved');
    });

    // Cada documento tiene su debounce y sus escrituras se completan en orden.
    this.autoSaveSubject
      .pipe(
        groupBy((job) => `${job.session}:${job.note._id}`, { duration: () => this.stopAutoSave }),
        mergeMap((jobs) =>
          jobs.pipe(
            debounceTime(800),
            concatMap(({ note, session }) => {
              if (session !== this.saveSession || !this.loadedNotes.has(note._id)) return EMPTY;
              this.saveStatus.set('saving');
              return this.http
                .put<Note>(`${this.apiUrl}/${note._id}`, {
                  title: note.title,
                  lead: note.lead,
                  space: note.space,
                  docType: note.docType,
                  docUrl: note.docUrl,
                  docData: note.docData,
                  tags: note.tags,
                  isFavorite: Boolean(note.isFavorite),
                  status: note.status ?? 'draft',
                  blocks: note.blocks,
                })
                .pipe(
                  takeUntil(this.stopAutoSave),
                  tap((updated) => {
                    this.savedPayloads.set(updated._id, this.getNotePayload(updated));
                    void this.offlineSync.remove(updated._id);
                    // Una respuesta anterior no sustituye una edición local más reciente.
                    if (this.loadedNotes.get(note._id) === note) {
                      this.loadedNotes.set(updated._id, updated);
                      this.pendingSaveIds.delete(updated._id);
                      if (this.currentNote()?._id === updated._id) this.currentNote.set(updated);
                      this.notesList.update((list) =>
                        list.map((n) => (n._id === updated._id ? this.summarize(updated) : n)),
                      );
                    }
                    this.saveStatus.set(this.pendingSaveIds.size ? 'unsaved' : 'saved');
                  }),
                  catchError((err) => {
                    console.error('Error during auto-save:', err);
                    if (err?.status === 0 || !this.offlineSync.isOnline()) {
                      void this.offlineSync.enqueue(note);
                    }
                    this.saveStatus.set('unsaved');
                    return of(null);
                  }),
                );
            }),
          ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe();
  }

  /**
   * Limpia el estado reactivo en memoria al cambiar de usuario o cerrar sesión.
   */
  clearState(): void {
    this.documentHistory.clear();
    void this.offlineSync.clearAll();
    this.saveSession++;
    this.stopAutoSave.next();
    this.noteLoadVersion++;
    this.listLoadVersion++;
    this.loadedNotes.clear();
    this.isLoadingNote.set(false);
    this.isLoadingList.set(false);
    this.noteLoadFailed.set(false);
    this.notesList.set([]);
    this.trashList.set([]);
    this.currentNote.set(null);
    this.openTabs.set([]);
    this.activeSpace.set('Research');
    this.savedPayloads.clear();
    this.pendingSaveIds.clear();
    this.saveStatus.set('saved');
    this.isReadingMode.set(false);
    this.documentWidthMode.set('notebook');
  }

  /**
   * Abre o enfoca una pestaña con la nota indicada.
   */
  openTab(note: Note): void {
    const tabs = this.openTabs();
    const existing = tabs.find((t) => t.noteId === note._id);
    if (!existing) {
      this.openTabs.update((prev) => [
        ...prev,
        {
          noteId: note._id,
          title: note.title || 'Untitled',
          space: note.space,
          docType: note.docType || 'block',
        },
      ]);
    } else if (existing.title !== note.title || existing.docType !== note.docType) {
      this.openTabs.update((prev) =>
        prev.map((t) =>
          t.noteId === note._id
            ? { ...t, title: note.title || 'Untitled', docType: note.docType || 'block' }
            : t,
        ),
      );
    }
  }

  /**
   * Cierra una pestaña abierta. Si es la pestaña activa, cambia automáticamente
   * a la pestaña vecina más próxima.
   */
  closeTab(noteId: string, event?: MouseEvent): void {
    if (event) {
      event.stopPropagation();
    }
    const currentTabs = this.openTabs();
    const index = currentTabs.findIndex((t) => t.noteId === noteId);
    if (index === -1) return;

    const updatedTabs = currentTabs.filter((t) => t.noteId !== noteId);
    this.openTabs.set(updatedTabs);
    if (this.isLocalNoteId(noteId)) {
      this.loadedNotes.delete(noteId);
      this.localFiles.remove(noteId);
      this.notesList.update((list) => list.filter((item) => item._id !== noteId));
    }

    if (this.currentNote()?._id === noteId) {
      if (updatedTabs.length > 0) {
        const nextIndex = Math.min(index, updatedTabs.length - 1);
        const nextTab = updatedTabs[nextIndex];
        this.loadNoteById(nextTab.noteId).subscribe();
      } else {
        this.currentNote.set(null);
      }
    }
  }

  /**
   * Cambia a una pestaña específica.
   */
  switchTab(noteId: string): void {
    if (this.currentNote()?._id === noteId) return;
    this.loadNoteById(noteId).subscribe();
  }

  /**
   * Navega a la pestaña anterior en el orden de pestañas.
   */
  goToPreviousTab(): void {
    const currentId = this.currentNote()?._id;
    if (!currentId) return;
    const tabs = this.openTabs();
    const idx = tabs.findIndex((t) => t.noteId === currentId);
    if (idx > 0) {
      this.loadNoteById(tabs[idx - 1].noteId).subscribe();
    }
  }

  /**
   * Navega a la siguiente pestaña en el orden de pestañas.
   */
  goToNextTab(): void {
    const currentId = this.currentNote()?._id;
    if (!currentId) return;
    const tabs = this.openTabs();
    const idx = tabs.findIndex((t) => t.noteId === currentId);
    if (idx >= 0 && idx < tabs.length - 1) {
      this.loadNoteById(tabs[idx + 1].noteId).subscribe();
    }
  }

  /**
   * Carga la lista de notas de un espacio.
   */
  loadNotes(space?: string): Observable<NoteSummary[]> {
    const targetSpace = space !== undefined ? space : this.activeSpace();
    const queryParam =
      targetSpace && targetSpace !== 'all'
        ? `&space=${encodeURIComponent(targetSpace)}`
        : '';

    return defer(() => {
      const version = ++this.listLoadVersion;
      this.isLoadingList.set(true);
      this.noteLoadFailed.set(false);
      return this.http.get<NoteSummary[]>(`${this.apiUrl}?view=summary${queryParam}`).pipe(
        tap((notes) => {
          if (version !== this.listLoadVersion) return;
          this.notesList.set(notes);
        }),
        finalize(() => {
          if (version === this.listLoadVersion) this.isLoadingList.set(false);
        }),
        catchError(error => {
          if (version === this.listLoadVersion) this.noteLoadFailed.set(true);
          return throwError(() => error);
        }),
      );
    });
  }

  /**
   * Obtiene el listado de metadatos de todas las notas del usuario en todos los espacios
   * sin modificar la selección ni el estado activo de la barra lateral.
   */
  getAllNotesSummary(): Observable<NoteSummary[]> {
    return this.http.get<NoteSummary[]>(`${this.apiUrl}?view=summary`);
  }

  isLocalNoteId(id?: string | null): boolean {
    return Boolean(id && id.startsWith('local-'));
  }

  /** Abre una nota local efímera (.docx / .xlsx / .pdf) sin guardarla en la base de datos. */
  openLocalNote(note: Note): Note {
    const now = new Date().toISOString();
    const normalized: Note = {
      ...note,
      space: note.space || 'Local',
      tags: note.tags || [],
      blocks: note.blocks || [],
      isFavorite: Boolean(note.isFavorite),
      status: note.status ?? 'draft',
      createdAt: note.createdAt || now,
      updatedAt: note.updatedAt || now,
    };
    this.loadedNotes.set(normalized._id, normalized);
    this.currentNote.set(normalized);
    this.saveStatus.set('saved');
    this.isReadingMode.set(false);
    this.documentWidthMode.set('notebook');
    this.openTab(normalized);
    this.notesList.update((list) => [this.summarize(normalized), ...list.filter((item) => item._id !== normalized._id)]);
    this.syncLocalRecent(normalized);
    return normalized;
  }

  private syncLocalRecent(note: Note): void {
    const fileEntry = this.localFiles.get(note._id);
    const existingRecent = this.localFiles.getRecent(note._id);
    const isDisk = Boolean(fileEntry?.filePath || existingRecent?.source === 'disk');
    const sizeBytes = isDisk
      ? (fileEntry?.bytes?.byteLength ?? existingRecent?.sizeBytes)
      : this.localFiles.saveLocalNoteSnapshot(note);

    this.localFiles.upsertRecent({
      id: note._id,
      title: note.title || 'Untitled',
      docType: (note.docType || 'block') as DocType,
      ...(fileEntry?.fileName ? { fileName: fileEntry.fileName } : existingRecent?.fileName ? { fileName: existingRecent.fileName } : {}),
      ...(fileEntry?.filePath ? { filePath: fileEntry.filePath } : existingRecent?.filePath ? { filePath: existingRecent.filePath } : {}),
      ...(sizeBytes !== undefined ? { sizeBytes } : {}),
      space: note.space || 'Local',
      isFavorite: Boolean(note.isFavorite),
      updatedAt: note.updatedAt || new Date().toISOString(),
      source: isDisk ? 'disk' : 'created',
    });
  }

  /** Guarda localmente documentos no binarios (block, canvas, slide, latex) pidiendo ubicación la primera vez. */
  async saveLocalNoteToDisk(note: Note): Promise<void> {
    const docType: DocType = (note.docType || 'block') as DocType;
    const extension = docType === 'latex' ? 'tex' : 'weave.json';
    const safeTitle = (note.title || 'documento').replace(/[\\/:*?"<>|]+/g, '-').trim() || 'documento';
    if (!this.localFiles.get(note._id)) {
      this.localFiles.register({
        noteId: note._id,
        docType,
        fileName: `${safeTitle}.${extension}`,
        fileHandle: null,
        lastModified: Date.now(),
        dirty: true,
      });
    }

    let blob: Blob;
    if (docType === 'latex') {
      const dd = (note.docData || {}) as Record<string, unknown>;
      const source = typeof dd['source'] === 'string'
        ? dd['source']
        : typeof dd['latex'] === 'string'
          ? dd['latex']
          : typeof dd['content'] === 'string'
            ? dd['content']
            : '';
      blob = new Blob([source], { type: 'text/x-tex;charset=utf-8' });
    } else {
      const payload = {
        weaveFormat: 1,
        docType,
        title: note.title || 'Untitled',
        lead: note.lead || '',
        space: note.space || 'Local',
        tags: note.tags || [],
        blocks: note.blocks || [],
        docData: note.docData ?? null,
      };
      blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    }

    this.saveStatus.set('saving');
    try {
      const res = await this.localFiles.writeLocalBlob(note._id, blob);
      if (res.mode === 'cancelled') {
        this.saveStatus.set('unsaved');
        return;
      }
      this.localFiles.markDirty(note._id, false);
      this.saveStatus.set('saved');
      this.syncLocalRecent({ ...note, updatedAt: new Date(res.lastModified).toISOString() });
    } catch (err) {
      console.error('Error saving local note to disk:', err);
      this.saveStatus.set('unsaved');
    }
  }

  /**
   * Crea una nota local efímera (sin backend) para trabajar sin iniciar sesión.
   * No se persiste en MongoDB; los archivos binarios asociados se registran aparte.
   */
  createLocalNote(options: { title?: string; space?: string; docType?: DocType; docData?: any } = {}): Note {
    const docType = options.docType ?? 'block';
    const defaultTitles: Record<DocType, string> = {
      block: 'Untitled note',
      sheet: 'Nueva Hoja de Cálculo',
      doc: 'Nuevo Documento',
      canvas: 'Nuevo Lienzo',
      slide: 'Nueva Presentación PowerPoint',
      latex: 'Nuevo documento LaTeX',
      pdf: 'Documento PDF',
    };
    const title = options.title?.trim() || defaultTitles[docType] || 'Untitled note';
    const now = new Date().toISOString();
    const blocks: Block[] =
      docType === 'block'
        ? [
            {
              id: `b-${Date.now()}-1`,
              type: 'text',
              order: 0,
              content: { format: 'richtext', html: '<p></p>' },
              metadata: {},
            },
          ]
        : [];
    const note: Note = {
      _id: `local-${docType}-${typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : Math.random().toString(36).slice(2)}`,
      userId: 'local',
      title,
      lead: '',
      space: options.space || 'Local',
      docType,
      docData: options.docData ?? null,
      tags: [],
      isFavorite: false,
      status: 'draft',
      deletedAt: null,
      blocks,
      createdAt: now,
      updatedAt: now,
    };
    return this.openLocalNote(note);
  }

  /**
   * Selecciona o carga una nota por su ID.
   */
  loadNoteById(id: string, historyIndex?: number): Observable<Note> {
    if (this.isLocalNoteId(id)) {
      const local = this.loadedNotes.get(id);
      if (local) {
        this.currentNote.set(local);
        this.isLoadingNote.set(false);
        this.noteLoadFailed.set(false);
        this.openTab(local);
        return of(local);
      }
      const snapshot = this.localFiles.loadLocalNoteSnapshot(id);
      if (snapshot) {
        this.isLoadingNote.set(false);
        this.noteLoadFailed.set(false);
        return of(this.openLocalNote(snapshot));
      }
    }
    return defer(() => {
      const version = ++this.noteLoadVersion;
      this.isLoadingNote.set(true);
      this.noteLoadFailed.set(false);
      return this.http.get<Note>(`${this.apiUrl}/${id}`).pipe(
        // La API puede seguir devolviendo la versión anterior mientras hay un guardado pendiente.
        map((note) => this.pendingSaveIds.has(id) ? (this.loadedNotes.get(id) ?? note) : note),
        tap((note) => {
          if (version !== this.noteLoadVersion) return;
          this.documentHistory.record(note._id, historyIndex);
          this.loadedNotes.set(note._id, note);
          this.currentNote.set(note);
          if (!this.pendingSaveIds.has(id)) this.savedPayloads.set(id, this.getNotePayload(note));
          this.saveStatus.set(this.pendingSaveIds.size ? 'unsaved' : 'saved');
          this.isReadingMode.set(false);
          this.documentWidthMode.set(note?.docData?.widthMode === 'full' ? 'full' : 'notebook');
          this.openTab(note);
        }),
        catchError(error => {
          if (version === this.noteLoadVersion) this.noteLoadFailed.set(true);
          return throwError(() => error);
        }),
        finalize(() => {
          if (version === this.noteLoadVersion) this.isLoadingNote.set(false);
        }),
      );
    });
  }

  /**
   * Obtiene una nota ya cargada en memoria sin hacer peticiones ni cambiar la pestaña activa.
   */
  getCachedNote(id: string): Note | undefined {
    if (this.currentNote()?._id === id) return this.currentNote()!;
    return this.loadedNotes.get(id);
  }

  getLiveNote(id?: string): Note | undefined {
    this.noteCacheRevision();
    if (!id) return undefined;
    if (this.currentNote()?._id === id) return this.currentNote()!;
    return this.loadedNotes.get(id);
  }

  private resolveTargetNote(targetNoteId?: string): Note | null {
    const current = this.currentNote();
    if (!targetNoteId || current?._id === targetNoteId) return current;
    return this.loadedNotes.get(targetNoteId) ?? null;
  }

  private commitUpdatedNote(updated: Note, syncMeta = false): void {
    if (this.isLocalNoteId(updated._id)) {
      updated = { ...updated, updatedAt: new Date().toISOString() };
      this.notesList.update((list) =>
        list.map((n) => (n._id === updated._id ? this.summarize(updated) : n)),
      );
    }
    this.loadedNotes.set(updated._id, updated);
    if (this.currentNote()?._id === updated._id) {
      this.currentNote.set(updated);
    }
    if (syncMeta) {
      this.notesList.update((list) =>
        list.map((n) => (n._id === updated._id ? this.summarize(updated) : n)),
      );
      this.openTabs.update((tabs) =>
        tabs.map((t) =>
          t.noteId === updated._id
            ? { ...t, title: updated.title || 'Untitled', docType: updated.docType || 'block' }
            : t,
        ),
      );
    }
    this.noteCacheRevision.update((v) => v + 1);
    this.triggerAutoSave(updated);
  }

  /**
   * Lista las notas hidratadas actualmente en memoria para lectura o edición cruzada.
   */
  getCachedNotes(): Note[] {
    const map = new Map<string, Note>(this.loadedNotes);
    const active = this.currentNote();
    if (active?._id) map.set(active._id, active);
    return Array.from(map.values());
  }

  /**
   * Aplica una actualización controlada a una nota (activa o en segundo plano) y activa autoguardado.
   */
  applyBackgroundPatch(noteId: string, updater: (note: Note) => Note): boolean {
    const existing = this.getCachedNote(noteId);
    if (!existing) return false;
    const updated = updater(existing);
    this.loadedNotes.set(noteId, updated);
    if (this.currentNote()?._id === noteId) {
      this.currentNote.set(updated);
    }
    this.notesList.update((list) =>
      list.map((n) => (n._id === noteId ? this.summarize(updated) : n)),
    );
    this.openTabs.update((tabs) =>
      tabs.map((t) =>
        t.noteId === noteId
          ? { ...t, title: updated.title || 'Untitled', docType: updated.docType || 'block' }
          : t,
      ),
    );
    this.triggerAutoSave(updated);
    return true;
  }

  /**
   * Obtiene una nota por su ID sin alterar la nota activa ni el historial de navegación.
   * Si ya está cargada en memoria, la reutiliza directamente.
   */
  getNoteById(id: string): Observable<Note> {
    if (this.currentNote()?._id === id) {
      return of(this.currentNote()!);
    }
    const cached = this.loadedNotes.get(id);
    if (cached) {
      return of(cached);
    }
    return this.http.get<Note>(`${this.apiUrl}/${id}`).pipe(
      tap((note) => this.loadedNotes.set(note._id, note))
    );
  }

  /**
   * Crea una nueva nota en el espacio activo del tipo especificado (bloque, hoja, doc, lienzo).
   */
  createNote(title?: string, space?: string, docType: DocType = 'block'): Observable<Note> {
    const s = space || this.activeSpace();
    const defaultTitles: Record<DocType, string> = {
      block: 'Untitled note',
      sheet: 'Nueva Hoja de Cálculo',
      doc: 'Nuevo Documento',
      canvas: 'Nuevo Lienzo',
      slide: 'Nueva Presentación PowerPoint',
      latex: 'Nuevo documento LaTeX',
      pdf: 'Documento PDF',
    };
    const t = title || defaultTitles[docType] || 'Untitled note';

    const initialBlocks: Block[] =
      docType === 'block'
        ? [
            {
              id: `b-${Date.now()}-1`,
              type: 'text',
              order: 0,
              content: { format: 'richtext', html: '<p></p>' },
              metadata: {},
            },
          ]
        : [];

    return this.http
      .post<Note>(this.apiUrl, {
        title: t,
        space: s,
        docType,
        docData: null,
        lead: '',
        tags: [],
        blocks: initialBlocks,
      })
      .pipe(
        tap((created) => {
          this.documentHistory.record(created._id);
          this.loadedNotes.set(created._id, created);
          this.notesList.update((list) => [this.summarize(created), ...list]);
          this.currentNote.set(created);
          this.savedPayloads.set(created._id, this.getNotePayload(created));
          this.saveStatus.set(this.pendingSaveIds.size ? 'unsaved' : 'saved');
          this.isReadingMode.set(false);
          this.documentWidthMode.set('notebook');
          this.openTab(created);
        }),
      );
  }

  /**
   * Actualiza los datos especializados del documento (Univer Sheet, Univer Doc o Lienzo) y dispara el autoguardado.
   * Si se especifica targetNoteId, asegura que sólo se modifique si la nota activa coincide con la nota emisora,
   * evitando que eventos asíncronos o retrasados de una pestaña sobrescriban otra pestaña abierta.
   */
  updateDocData(docData: any, targetNoteId?: string): void {
    const note = this.currentNote();
    if (targetNoteId && note?._id !== targetNoteId) {
      // Actualizar la nota en memoria y activar autoguardado en segundo plano
      const cached = this.loadedNotes.get(targetNoteId);
      if (cached) {
        const summary = this.notesList().find(item => item._id === targetNoteId);
        const updatedTarget: Note = { ...cached, space: summary?.space ?? cached.space, docData };
        this.commitUpdatedNote(updatedTarget);
      }
      return;
    }
    if (!note) return;

    const updatedNote: Note = {
      ...note,
      docData,
    };
    this.commitUpdatedNote(updatedNote);
  }

  /**
   * Fuerza el guardado manual e inmediato de la nota actual en la base de datos sin esperar el debounce.
   */
  saveCurrentNote(): void {
    const note = this.currentNote();
    if (!note) return;
    if (this.isLocalNoteId(note._id)) {
      if (note.docType === 'doc' || note.docType === 'sheet' || note.docType === 'pdf') return;
      void this.saveLocalNoteToDisk(note);
      return;
    }
    this.saveStatus.set('saving');
    this.http
      .put<Note>(`${this.apiUrl}/${note._id}`, {
        title: note.title,
        lead: note.lead,
        space: note.space,
        tags: note.tags,
        isFavorite: Boolean(note.isFavorite),
        status: note.status ?? 'draft',
        docType: note.docType,
        docData: note.docData,
        blocks: note.blocks,
      })
      .pipe(
        takeUntil(this.stopAutoSave),
        tap((updated) => {
          this.savedPayloads.set(updated._id, this.getNotePayload(updated));
          void this.offlineSync.remove(updated._id);
          this.loadedNotes.set(updated._id, updated);
          this.pendingSaveIds.delete(updated._id);
          if (this.currentNote()?._id === updated._id) this.currentNote.set(updated);
          this.notesList.update((list) =>
            list.map((n) => (n._id === updated._id ? this.summarize(updated) : n)),
          );
          this.saveStatus.set('saved');
        }),
        catchError((err) => {
          console.error('Error during manual save:', err);
          if (err?.status === 0 || !this.offlineSync.isOnline()) {
            void this.offlineSync.enqueue(note);
          }
          this.saveStatus.set('unsaved');
          return of(null);
        }),
      )
      .subscribe();
  }

  /**
   * Actualiza el título o encabezado de la nota activa si existen cambios reales.
   */
  updateMeta(
    updates: { title?: string; lead?: string; tags?: string[]; isFavorite?: boolean; status?: NoteStatus },
    targetNoteId?: string,
  ): void {
    const note = this.resolveTargetNote(targetNoteId);
    if (!note) return;

    let hasChanged = false;
    if (updates.title !== undefined && updates.title !== note.title) {
      hasChanged = true;
    }
    if (updates.lead !== undefined && updates.lead !== note.lead) hasChanged = true;
    if (updates.tags !== undefined && JSON.stringify(updates.tags) !== JSON.stringify(note.tags)) hasChanged = true;
    if (updates.isFavorite !== undefined && updates.isFavorite !== Boolean(note.isFavorite)) hasChanged = true;
    if (updates.status !== undefined && updates.status !== (note.status ?? 'draft')) hasChanged = true;

    if (!hasChanged) return;

    const updatedNote: Note = {
      ...note,
      ...updates,
    };
    this.commitUpdatedNote(updatedNote, true);
  }

  /**
   * Añade un bloque en una posición determinada.
   */
  addBlock(type: BlockType, afterIndex?: number, targetNoteId?: string): void {
    const note = this.resolveTargetNote(targetNoteId);
    if (!note) return;

    const newBlock: Block = {
      id: `b-${Date.now()}-${Math.random().toString(36).substr(2, 5)}`,
      type,
      order: 0,
      content: this.getDefaultContentForType(type),
      metadata: {},
    };

    const currentBlocks = [...note.blocks];
    const insertAt =
      afterIndex !== undefined && afterIndex >= 0
        ? afterIndex + 1
        : currentBlocks.length;

    currentBlocks.splice(insertAt, 0, newBlock);

    // Normalizar órdenes
    currentBlocks.forEach((b, idx) => (b.order = idx));

    const updatedNote: Note = {
      ...note,
      blocks: currentBlocks,
    };

    this.commitUpdatedNote(updatedNote);
  }

  /**
   * Actualiza el contenido de un bloque si existen cambios reales y activa el guardado.
   */
  updateBlockContent(blockId: string, contentUpdate: Record<string, any>, targetNoteId?: string): void {
    const note = this.resolveTargetNote(targetNoteId);
    if (!note) return;

    const currentBlock = note.blocks.find((b) => b.id === blockId);
    if (!currentBlock) return;

    // Verificar si el contenido realmente cambió
    let hasChanged = false;
    for (const key of Object.keys(contentUpdate)) {
      const oldVal = currentBlock.content?.[key];
      const newVal = contentUpdate[key];
      if (typeof newVal === 'object' && newVal !== null) {
        if (JSON.stringify(oldVal) !== JSON.stringify(newVal)) {
          hasChanged = true;
          break;
        }
      } else if (oldVal !== newVal) {
        hasChanged = true;
        break;
      }
    }

    if (!hasChanged) {
      return; // Sin cambios reales: no disparar guardado automático innecesario
    }

    const updatedBlocks = note.blocks.map((b) => {
      if (b.id === blockId) {
        return {
          ...b,
          content: { ...b.content, ...contentUpdate },
        };
      }
      return b;
    });

    const updatedNote: Note = {
      ...note,
      blocks: updatedBlocks,
    };

    this.commitUpdatedNote(updatedNote);
  }

  /**
   * Elimina un bloque por ID.
   */
  removeBlock(blockId: string, targetNoteId?: string): void {
    const note = this.resolveTargetNote(targetNoteId);
    if (!note) return;

    const updatedBlocks = note.blocks
      .filter((b) => b.id !== blockId)
      .map((b, idx) => ({ ...b, order: idx }));

    const updatedNote: Note = {
      ...note,
      blocks: updatedBlocks,
    };

    this.commitUpdatedNote(updatedNote);
  }

  /**
   * Mueve un bloque arriba o abajo en la jerarquía.
   */
  moveBlock(blockId: string, direction: 'up' | 'down', targetNoteId?: string): void {
    const note = this.resolveTargetNote(targetNoteId);
    if (!note) return;

    const index = note.blocks.findIndex((b) => b.id === blockId);
    if (index === -1) return;

    const targetIndex = direction === 'up' ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= note.blocks.length) return;

    const blocks = [...note.blocks];
    const temp = blocks[index];
    blocks[index] = blocks[targetIndex];
    blocks[targetIndex] = temp;

    blocks.forEach((b, idx) => (b.order = idx));

    const updatedNote: Note = {
      ...note,
      blocks,
    };

    this.commitUpdatedNote(updatedNote);
  }

  /**
   * Mueve un bloque de un índice a otro en la lista de bloques (arrastrar y soltar).
   */
  moveBlockTo(fromIndex: number, toIndex: number, targetNoteId?: string): void {
    const note = this.resolveTargetNote(targetNoteId);
    if (!note) return;
    if (fromIndex < 0 || fromIndex >= note.blocks.length) return;
    if (toIndex < 0 || toIndex >= note.blocks.length) return;
    if (fromIndex === toIndex) return;

    const blocks = [...note.blocks];
    const [movedBlock] = blocks.splice(fromIndex, 1);
    blocks.splice(toIndex, 0, movedBlock);

    blocks.forEach((b, idx) => (b.order = idx));

    const updatedNote: Note = {
      ...note,
      blocks,
    };

    this.commitUpdatedNote(updatedNote);
  }

  /**
   * Elimina la nota completa.
   */
  deleteCurrentNote(): Observable<any> {
    const note = this.currentNote();
    if (!note) return of(null);
    return this.deleteNote(note._id);
  }

  /** El ID queda fijado al abrir la confirmación, aunque después cambie el archivo activo. */
  deleteNote(noteIdToDelete: string): Observable<any> {
    const removeLocal = () => {
      this.loadedNotes.delete(noteIdToDelete);
      this.localFiles.remove(noteIdToDelete);
      this.documentHistory.remove(noteIdToDelete);
      this.savedPayloads.delete(noteIdToDelete);
      this.pendingSaveIds.delete(noteIdToDelete);
      this.closeTab(noteIdToDelete);
      if (this.currentNote()?._id === noteIdToDelete) this.currentNote.set(null);
      const remaining = this.notesList().filter((n) => n._id !== noteIdToDelete);
      this.notesList.set(remaining);
    };
    if (this.isLocalNoteId(noteIdToDelete)) {
      removeLocal();
      return of({ success: true });
    }
    return this.http.delete(`${this.apiUrl}/${noteIdToDelete}`).pipe(
      tap(removeLocal),
    );
  }

  /**
   * Mueve una nota a un directorio o espacio destino.
   */
  moveNoteToSpace(noteId: string, targetSpace: string): Observable<Note> {
    return this.http
      .put<Note>(`${this.apiUrl}/${noteId}`, { space: targetSpace })
      .pipe(
        tap((updated) => {
          this.loadedNotes.set(updated._id, updated);
          this.notesList.update((list) =>
            list.map((n) => (n._id === noteId ? { ...n, space: targetSpace } : n)),
          );
          if (this.currentNote()?._id === noteId) {
            this.currentNote.update((curr) => (curr ? { ...curr, space: targetSpace } : null));
          }
        }),
      );
  }

  /**
   * Sube una imagen al servidor de activos dentro de la carpeta del documento activo si existe.
   */
  uploadImage(file: File, noteId?: string): Observable<{ url: string; originalName: string }> {
    const formData = new FormData();
    formData.append('file', file);
    const resolvedNoteId = noteId ?? this.currentNote()?._id;
    if (resolvedNoteId) formData.append('noteId', resolvedNoteId);
    return this.http.post<{ url: string; originalName: string }>(
      `${this.assetsUrl}/upload`,
      formData,
    );
  }

  /**
   * Sube una imagen codificada en base64 / Data URL al servidor, guardándola
   * físicamente en la carpeta `assets/` del documento activo (local + R2).
   */
  uploadBase64Image(
    dataUrl: string,
    filename?: string,
    noteId?: string,
  ): Observable<{ url: string; filename: string }> {
    const resolvedNoteId = noteId ?? this.currentNote()?._id;
    return this.http.post<{ url: string; filename: string }>(
      `${this.assetsUrl}/upload-base64`,
      { dataUrl, filename, ...(resolvedNoteId ? { noteId: resolvedNoteId } : {}) },
    );
  }

  /**
   * Carga el contenido binario de un documento especializado desde su URL de
   * referencia física (por ejemplo, el archivo .pptx guardado en disco en 'docUrl').
   */
  loadDocFile(url: string): Observable<ArrayBuffer> {
    const fullUrl = /^https?:\/\//i.test(url)
      ? url
      : this.serverBaseUrl
      ? `${this.serverBaseUrl}${url}`
      : url;
    return this.http.get(fullUrl, { responseType: 'arraybuffer' });
  }

  /**
   * Sube un archivo o documento (PDF, Word, Excel, PPTX, etc.) al servidor de activos.
   */
  uploadAsset(
    file: File,
    noteId?: string,
  ): Observable<{ url: string; originalName: string; mimeType: string; size: number }> {
    const formData = new FormData();
    formData.append('file', file);
    const resolvedNoteId = noteId ?? this.currentNote()?._id;
    if (resolvedNoteId) formData.append('noteId', resolvedNoteId);
    return this.http.post<{ url: string; originalName: string; mimeType: string; size: number }>(
      `${this.assetsUrl}/upload`,
      formData,
    );
  }

  /**
   * Contenido inicial según el tipo de bloque.
   */
  private getDefaultContentForType(type: BlockType): Record<string, any> {
    switch (type) {
      case 'text':
        return { format: 'richtext', html: '<p></p>' };
      case 'code':
        return {
          language: 'python',
          code: 'def attention(query, key, value):\n    scores = query @ key.transpose(-2, -1)\n    weights = scores.softmax(dim=-1)\n    return weights @ value',
        };
      case 'latex':
        return { formula: '' };
      case 'sheet':
        return {
          cells: [
            ['Layer', 'Heads', 'Dimension', 'Score'],
            ['Baseline', '8', '512', '0.842'],
            ['Optimized', '12', '768', '0.917'],
            ['Sparse', '16', '1024', '0.901'],
          ],
        };
      case 'canvas':
        return { snapshot: null };
      case 'mermaid':
        return {
          chart: 'graph TD\n    A[Input tokens] --> B[Transformer Encoder]\n    B --> C[Attention Context]\n    C --> D[Output Projection]',
        };
      case 'image':
        return {
          url: '',
          caption: '',
        };
      case 'file':
        return {
          url: '',
          name: '',
          size: 0,
          mimeType: '',
          extension: '',
        };
      case 'live-embed':
        return {
          sourceNoteId: '',
          sourceTitle: '',
          sheetName: '',
          range: 'A1:D6',
          mode: 'table',
          chartId: '',
          headers: [],
          rows: [],
          chartData: null,
          lastSyncedAt: null,
        };
    }
  }

  private getNotePayload(note: Note): string {
    return JSON.stringify({
      title: note.title,
      lead: note.lead,
      space: note.space,
      docType: note.docType,
      docData: note.docData,
      tags: note.tags,
      isFavorite: Boolean(note.isFavorite),
      status: note.status ?? 'draft',
      blocks: note.blocks,
    });
  }

  private triggerAutoSave(note: Note): void {
    this.loadedNotes.set(note._id, note);
    if (this.isLocalNoteId(note._id)) {
      this.localFiles.markDirty(note._id, true);
      this.saveStatus.set('unsaved');
      this.syncLocalRecent({ ...note, updatedAt: new Date().toISOString() });
      return;
    }
    const payload = this.getNotePayload(note);
    if (payload === this.savedPayloads.get(note._id) && !this.pendingSaveIds.has(note._id)) {
      return; // El contenido es idéntico al guardado: no activar guardado en base de datos
    }
    this.saveStatus.set('unsaved');
    this.pendingSaveIds.add(note._id);
    this.autoSaveSubject.next({ note, session: this.saveSession });
  }

  private summarize(note: Note): NoteSummary {
    const { blocks, docData, ...summary } = note;
    return summary;
  }

  /** Solo metadatos para referencias; no cambia selección, pestañas ni espacio activo. */
  listDocumentReferences(): Observable<NoteSummary[]> {
    if (this.isLocalNoteId(this.currentNote()?._id)) return of([]);
    return this.http.get<NoteSummary[]>(`${this.apiUrl}?view=summary`);
  }

  fetchFreshNoteById(id: string): Observable<Note> {
    if (this.pendingSaveIds.has(id)) {
      const cached = this.loadedNotes.get(id);
      if (cached) return of(cached);
    }
    return this.http.get<Note>(`${this.apiUrl}/${id}`).pipe(
      map((note) => (this.pendingSaveIds.has(id) ? (this.loadedNotes.get(id) ?? note) : note)),
      tap((note) => {
        if (!this.pendingSaveIds.has(id)) {
          this.loadedNotes.set(note._id, note);
        }
      }),
    );
  }

  getBacklinks(noteId: string): Observable<NoteSummary[]> {
    if (this.isLocalNoteId(noteId)) return of([]);
    return this.http.get<NoteSummary[]>(`${this.apiUrl}/${noteId}/backlinks`);
  }

  getKnowledgeGraph(space?: string): Observable<KnowledgeGraphPayload> {
    const query = space && space !== 'all' ? `?space=${encodeURIComponent(space)}` : '';
    return this.http.get<KnowledgeGraphPayload>(`${this.apiUrl}/graph${query}`);
  }

  searchNotes(params: {
    q?: string;
    space?: string;
    tag?: string;
    status?: NoteStatus;
    docType?: string;
    favorite?: boolean;
    limit?: number;
  }): Observable<NoteSearchResult[]> {
    const qs = new URLSearchParams();
    if (params.q?.trim()) qs.set('q', params.q.trim());
    if (params.space && params.space !== 'all') qs.set('space', params.space);
    if (params.tag) qs.set('tag', params.tag);
    if (params.status) qs.set('status', params.status);
    if (params.docType) qs.set('docType', params.docType);
    if (params.favorite) qs.set('favorite', 'true');
    if (params.limit) qs.set('limit', String(params.limit));
    const query = qs.toString();
    return this.http.get<NoteSearchResult[]>(`${this.apiUrl}/search${query ? `?${query}` : ''}`);
  }

  toggleFavorite(noteId?: string): Observable<Note | null> {
    const targetId = noteId ?? this.currentNote()?._id;
    if (!targetId) return of(null);
    const currentItem =
      this.currentNote()?._id === targetId
        ? this.currentNote()!
        : this.notesList().find((n) => n._id === targetId);
    const nextFavorite = !Boolean(currentItem?.isFavorite);

    if (this.isLocalNoteId(targetId)) {
      if (this.currentNote()?._id === targetId) {
        this.updateMeta({ isFavorite: nextFavorite });
      } else {
        this.notesList.update((list) =>
          list.map((n) => (n._id === targetId ? { ...n, isFavorite: nextFavorite } : n)),
        );
      }
      this.localFiles.toggleRecentFavorite(targetId);
      return of(null);
    }

    if (this.currentNote()?._id === targetId) {
      this.updateMeta({ isFavorite: nextFavorite });
    }

    return this.http.put<Note>(`${this.apiUrl}/${targetId}`, { isFavorite: nextFavorite }).pipe(
      tap((updated) => {
        if (this.loadedNotes.has(updated._id)) this.loadedNotes.set(updated._id, updated);
        if (this.currentNote()?._id === updated._id) {
          this.currentNote.update((curr) => (curr ? { ...curr, isFavorite: updated.isFavorite } : curr));
        }
        this.notesList.update((list) =>
          list.map((n) => (n._id === updated._id ? { ...n, isFavorite: updated.isFavorite } : n)),
        );
      }),
    );
  }

  setStatus(noteId: string, status: NoteStatus): Observable<Note> {
    if (this.currentNote()?._id === noteId) {
      this.updateMeta({ status });
    }
    return this.http.put<Note>(`${this.apiUrl}/${noteId}`, { status }).pipe(
      tap((updated) => {
        if (this.loadedNotes.has(updated._id)) this.loadedNotes.set(updated._id, updated);
        if (this.currentNote()?._id === updated._id) {
          this.currentNote.update((curr) => (curr ? { ...curr, status: updated.status } : curr));
        }
        this.notesList.update((list) =>
          list.map((n) => (n._id === updated._id ? { ...n, status: updated.status } : n)),
        );
      }),
    );
  }

  loadTrash(): Observable<NoteSummary[]> {
    return this.http.get<NoteSummary[]>(`${this.apiUrl}/trash`).pipe(
      tap((items) => this.trashList.set(items)),
    );
  }

  restoreNote(id: string): Observable<Note> {
    return this.http.post<Note>(`${this.apiUrl}/${id}/restore`, {}).pipe(
      tap((restored) => {
        this.trashList.update((list) => list.filter((n) => n._id !== id));
        this.loadedNotes.set(restored._id, restored);
        this.notesList.update((list) => [this.summarize(restored), ...list.filter((n) => n._id !== id)]);
      }),
    );
  }

  permanentlyDeleteNote(id: string): Observable<{ success: boolean }> {
    return this.http.delete<{ success: boolean }>(`${this.apiUrl}/${id}/permanent`).pipe(
      tap(() => {
        this.trashList.update((list) => list.filter((n) => n._id !== id));
      }),
    );
  }

  emptyTrash(): Observable<{ success: boolean; deletedCount: number }> {
    return this.http.delete<{ success: boolean; deletedCount: number }>(`${this.apiUrl}/trash/empty`).pipe(
      tap(() => this.trashList.set([])),
    );
  }

  listVersions(noteId: string): Observable<NoteVersionSummary[]> {
    return this.http.get<NoteVersionSummary[]>(`${this.apiUrl}/${noteId}/versions`);
  }

  createVersion(noteId: string, label?: string): Observable<NoteVersionSummary> {
    return this.http.post<NoteVersionSummary>(`${this.apiUrl}/${noteId}/versions`, {
      ...(label ? { label } : {}),
    });
  }

  getVersionDetail(noteId: string, versionId: string): Observable<NoteVersionDetail> {
    return this.http.get<NoteVersionDetail>(`${this.apiUrl}/${noteId}/versions/${versionId}`);
  }

  restoreVersion(noteId: string, versionId: string): Observable<Note> {
    return this.http.post<Note>(`${this.apiUrl}/${noteId}/versions/${versionId}/restore`, {}).pipe(
      tap((restored) => {
        this.loadedNotes.set(restored._id, restored);
        this.savedPayloads.set(restored._id, this.getNotePayload(restored));
        this.pendingSaveIds.delete(restored._id);
        if (this.currentNote()?._id === restored._id) {
          this.currentNote.set(restored);
        }
        this.notesList.update((list) =>
          list.map((n) => (n._id === restored._id ? this.summarize(restored) : n)),
        );
        this.openTabs.update((tabs) =>
          tabs.map((t) => (t.noteId === restored._id ? { ...t, title: restored.title } : t)),
        );
        this.saveStatus.set('saved');
      }),
    );
  }

  exportBackup(space?: string): Observable<WorkspaceBackupPayload> {
    const query = space && space !== 'all' ? `?space=${encodeURIComponent(space)}` : '';
    return this.http.get<WorkspaceBackupPayload>(`${this.apiUrl}/backup/export${query}`);
  }

  importBackup(
    payload: WorkspaceBackupPayload,
  ): Observable<{ success: boolean; importedSpaces: number; importedNotes: number; notes: Note[] }> {
    return this.http
      .post<{ success: boolean; importedSpaces: number; importedNotes: number; notes: Note[] }>(
        `${this.apiUrl}/backup/import`,
        payload,
      )
      .pipe(
        tap((res) => {
          if (Array.isArray(res.notes)) {
            const summaries = res.notes.map((n) => this.summarize(n));
            this.notesList.update((list) => [...summaries, ...list]);
          }
        }),
      );
  }
}
