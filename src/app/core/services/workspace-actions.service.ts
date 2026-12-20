import { Injectable, NgZone, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { DialogRequest } from '../models/dialog.model';
import { DocType, Note, NoteSummary } from '../models/note.model';
import { Space } from '../models/space.model';
import type {
  CreateDocumentModalRequest,
  CreateDocumentSelection,
} from '../../shared/components/new-document-modal/new-document-modal.component';
import { DialogService } from './dialog.service';
import { I18nService } from './i18n.service';
import { LocalFileRegistryService } from './local-file-registry.service';
import { NotesService } from './notes.service';
import { SpacesService } from './spaces.service';

/** Flujos compartidos de creación, nombres y eliminación. No duplica formularios en el shell. */
@Injectable({ providedIn: 'root' })
export class WorkspaceActionsService {
  private readonly dialogs = inject(DialogService);
  private readonly notes = inject(NotesService);
  private readonly spaces = inject(SpacesService);
  private readonly i18n = inject(I18nService);
  private readonly localFiles = inject(LocalFileRegistryService);
  private readonly router = inject(Router);
  private readonly ngZone = inject(NgZone);
  private tauriListenerInitialized = false;
  readonly createModalRequest = signal<CreateDocumentModalRequest | null>(null);
  private text(es: string, en: string): string { return this.i18n.currentLang() === 'es' ? es : en; }

  createDocument(space?: Space, onCreated?: (note: Note) => void): void {
    const path = this.resolvePath(space);
    this.createModalRequest.set({ spacePath: path, local: false, onCreated });
  }

  /** Flujo de creación para invitados: los documentos viven en local sin llamar a la API. */
  createLocalDocumentFlow(space?: Space, onCreated?: (note: Note) => void): void {
    const path = this.resolvePath(space);
    this.createModalRequest.set({ spacePath: path, local: true, onCreated });
  }

  /** Crea directamente un tipo de documento concreto (tarjetas del dashboard y tipos del sidebar). */
  createDocumentByType(
    type: DocType,
    local = false,
    space?: Space,
    onCreated?: (note: Note) => void,
  ): void {
    const path = this.resolvePath(space);
    this.createModalRequest.set({ spacePath: path, local, initialType: type, onCreated });
  }

  async confirmCreateModal(selection: CreateDocumentSelection): Promise<void> {
    const req = this.createModalRequest();
    this.createModalRequest.set(null);
    if (!req) return;

    if (selection.id === 'import_file') {
      await this.handleOfficeFileFlow(req.spacePath, req.local, req.onCreated);
      return;
    }
    if (selection.id === 'open_local') {
      await this.handleOfficeFileFlow(req.spacePath, true, req.onCreated);
      return;
    }

    const docType = selection.id as DocType;
    if (req.local) {
      const note = this.createLocalDocument(docType, selection.name, req.spacePath, selection.templateId);
      req.onCreated?.(note);
      return;
    }

    const created = await firstValueFrom(this.notes.createNote(selection.name, req.spacePath, docType));
    if (docType === 'doc' && selection.templateId) {
      const docData = {
        v: 2 as const,
        docTitle: selection.name,
        activeTemplateId: selection.templateId,
        pages: [{ id: 'page-1', html: '<p><br></p>' }],
        viewMode: 'print' as const,
      };
      this.notes.updateDocData(docData, created._id);
      req.onCreated?.({ ...created, docData });
      return;
    }
    req.onCreated?.(created);
  }

  /** Importa un .docx / .xlsx / .pdf al espacio de trabajo o lo abre en local si no hay sesión. */
  async importDocument(localOnly = false): Promise<void> {
    const path = this.resolvePath();
    await this.handleOfficeFileFlow(path, localOnly);
  }

  private resolvePath(space?: Space): string {
    if (space) return space.path || space.name;
    return this.notes.activeSpace() === 'all' ? 'Research' : this.notes.activeSpace() || 'Research';
  }

  private documentTypes(path: string, onCreated?: (note: Note) => void, local = false): DialogRequest {
    return {
      kind: 'choice', title: this.text('Nuevo documento', 'New document'), icon: 'file',
      step: this.text('Paso 1 de 2 · Tipo', 'Step 1 of 2 · Type'),
      message: this.text('Elige el tipo de documento que quieres crear.', 'Choose the type of document to create.'),
      choices: [
        { value: 'block', icon: 'file-text', label: this.i18n.t('doc_type.block_title'), description: this.i18n.t('doc_type.block_desc') },
        { value: 'doc', icon: 'file-text', label: this.i18n.t('doc_type.doc_title'), description: this.i18n.t('doc_type.doc_desc') },
        { value: 'latex', icon: 'sigma', label: this.i18n.t('doc_type.latex_title'), description: this.i18n.t('doc_type.latex_desc') },
        { value: 'sheet', icon: 'sheet', label: this.i18n.t('doc_type.sheet_title'), description: this.i18n.t('doc_type.sheet_desc') },
        { value: 'canvas', icon: 'canvas', label: this.i18n.t('doc_type.canvas_title'), description: this.i18n.t('doc_type.canvas_desc') },
        { value: 'slide', icon: 'presentation', label: this.i18n.t('doc_type.slide_title'), description: this.i18n.t('doc_type.slide_desc') },
        { value: 'pdf', icon: 'file-text', label: this.i18n.t('doc_type.pdf_title'), description: this.i18n.t('doc_type.pdf_desc') },
        {
          value: 'import_file',
          icon: 'upload',
          label: this.text('Importar Word, Excel o PDF', 'Import Word, Excel or PDF'),
          description: this.text('Crea un documento en tu espacio desde un .docx, .xlsx o .pdf', 'Create a workspace document from a .docx, .xlsx or .pdf file'),
        },
        {
          value: 'open_local',
          icon: 'file-text',
          label: this.text('Abrir archivo local (sin BD)', 'Open local file (no DB)'),
          description: this.text('Edita un .docx, .xlsx o .pdf sin guardarlo en la base de datos', 'Edit a .docx, .xlsx or .pdf without saving to the database'),
        },
      ],
      onSubmit: (type) => {
        if (type === 'import_file') return this.handleOfficeFileFlow(path, local, onCreated);
        if (type === 'open_local') return this.handleOfficeFileFlow(path, true, onCreated);
        return this.documentName(type as DocType, path, onCreated, local);
      },
    };
  }

  initTauriFileOpenListener(): void {
    if (this.tauriListenerInitialized || !this.localFiles.isTauri()) return;
    this.tauriListenerInitialized = true;
    void this.localFiles.listenOpenLocalFile((filePath) => {
      void this.ngZone.run(async () => {
        const opened = await this.openLocalFileFromPath(filePath);
        if (opened && (this.router.url.startsWith('/login') || this.router.url.startsWith('/register'))) {
          await this.router.navigate(['/']);
        }
      });
    });
  }

  async openLocalFileFromPath(filePath: string): Promise<boolean> {
    if (!filePath) return false;
    const existingId = this.localFiles.findNoteIdByPath(filePath);
    if (existingId && this.notes.openTabs().some((t) => t.noteId === existingId)) {
      this.notes.loadNoteById(existingId).subscribe();
      return true;
    }
    const loaded = await this.localFiles.readFileFromPath(filePath, { skipPdfBytes: true });
    if (!loaded) return false;
    this.localFiles.setLocalMode(true);
    await this.openParsedOfficeFile(loaded.file, loaded.docType, 'Research', true, null, filePath);
    return true;
  }

  async openTauriLaunchFileIfPresent(): Promise<void> {
    this.initTauriFileOpenListener();
    const launchPath =
      (await this.localFiles.getLaunchFilePath()) ?? this.localFiles.getRememberedLocalFilePath();
    if (!launchPath) return;
    await this.openLocalFileFromPath(launchPath);
  }

  async openLocalOfficeWithoutLogin(): Promise<boolean> {
    const picked = await this.localFiles.pickOfficeFile(true);
    if (!picked) return false;
    this.localFiles.setLocalMode(true);
    await this.openParsedOfficeFile(
      picked.file,
      picked.docType,
      'Research',
      true,
      picked.fileHandle,
      picked.filePath,
    );
    return true;
  }

  private async handleOfficeFileFlow(
    path: string,
    localOnly: boolean,
    onCreated?: (note: Note) => void,
  ): Promise<void> {
    const picked = await this.localFiles.pickOfficeFile(localOnly);
    if (!picked) return;
    await this.openParsedOfficeFile(
      picked.file,
      picked.docType,
      path,
      localOnly,
      picked.fileHandle,
      picked.filePath,
      onCreated,
    );
  }

  private async openParsedOfficeFile(
    file: File,
    docType: DocType,
    path: string,
    localOnly: boolean,
    fileHandle: import('./local-file-registry.service').LocalFileHandle | null,
    filePath?: string,
    onCreated?: (note: Note) => void,
  ): Promise<void> {
    const baseTitle = file.name.replace(/(\.weave\.json|\.[^.]+)$/i, '').trim() || 'Documento';

    if (docType === 'latex') {
      const source = await file.text();
      const latexDocData = { source, content: source };
      if (localOnly) {
        const localId = `local-latex-${crypto.randomUUID()}`;
        this.localFiles.register({
          noteId: localId,
          docType: 'latex',
          fileName: file.name,
          ...(filePath ? { filePath } : {}),
          fileHandle,
          lastModified: file.lastModified,
          dirty: false,
        });
        this.localFiles.upsertRecent({
          id: localId,
          title: baseTitle,
          docType: 'latex',
          fileName: file.name,
          ...(filePath ? { filePath } : {}),
          sizeBytes: file.size || undefined,
          space: path,
          updatedAt: new Date().toISOString(),
          source: 'disk',
        });
        const localNote: Note = {
          _id: localId,
          userId: 'local',
          title: baseTitle,
          space: path,
          blocks: [],
          tags: [],
          docType: 'latex',
          docData: latexDocData,
        };
        this.notes.openLocalNote(localNote);
        onCreated?.(localNote);
        return;
      }
      const created = await firstValueFrom(this.notes.createNote(baseTitle, path, 'latex'));
      this.notes.updateDocData(latexDocData, created._id);
      onCreated?.({ ...created, docData: latexDocData });
      return;
    }

    if (docType === 'block' || docType === 'canvas' || docType === 'slide') {
      const raw = await file.text();
      let parsed: Record<string, unknown> = {};
      try {
        parsed = JSON.parse(raw) as Record<string, unknown>;
      } catch {
        parsed = {};
      }
      const resolvedType: DocType =
        parsed['docType'] === 'canvas' || parsed['docType'] === 'slide' || parsed['docType'] === 'block'
          ? (parsed['docType'] as DocType)
          : docType;
      const resolvedTitle = typeof parsed['title'] === 'string' && parsed['title'].trim() ? parsed['title'] : baseTitle;
      const resolvedBlocks = Array.isArray(parsed['blocks']) ? (parsed['blocks'] as Note['blocks']) : [];
      const resolvedTags = Array.isArray(parsed['tags']) ? (parsed['tags'] as string[]) : [];
      const resolvedLead = typeof parsed['lead'] === 'string' ? parsed['lead'] : '';
      const resolvedDocData = parsed['docData'] ?? null;

      if (localOnly) {
        const localId = `local-${resolvedType}-${crypto.randomUUID()}`;
        this.localFiles.register({
          noteId: localId,
          docType: resolvedType,
          fileName: file.name,
          ...(filePath ? { filePath } : {}),
          fileHandle,
          lastModified: file.lastModified,
          dirty: false,
        });
        this.localFiles.upsertRecent({
          id: localId,
          title: resolvedTitle,
          docType: resolvedType,
          fileName: file.name,
          ...(filePath ? { filePath } : {}),
          sizeBytes: file.size || undefined,
          space: path,
          updatedAt: new Date().toISOString(),
          source: 'disk',
        });
        const localNote: Note = {
          _id: localId,
          userId: 'local',
          title: resolvedTitle,
          lead: resolvedLead,
          space: path,
          blocks: resolvedBlocks,
          tags: resolvedTags,
          docType: resolvedType,
          docData: resolvedDocData,
        };
        this.notes.openLocalNote(localNote);
        onCreated?.(localNote);
        return;
      }
      const created = await firstValueFrom(this.notes.createNote(resolvedTitle, path, resolvedType));
      this.notes.updateDocData(resolvedDocData, created._id);
      onCreated?.({ ...created, docData: resolvedDocData });
      return;
    }

    if (docType === 'pdf') {
      const useTauriRangeStream = Boolean(localOnly && filePath && this.localFiles.isTauri());
      const bytes = useTauriRangeStream ? undefined : new Uint8Array(await file.arrayBuffer());
      const pdfDocData = {
        v: 1 as const,
        title: baseTitle,
        fileName: file.name,
        isLocal: localOnly,
      };
      if (localOnly) {
        const localId = `local-pdf-${crypto.randomUUID()}`;
        const sizeBytes = useTauriRangeStream && filePath
          ? await this.localFiles.getLocalFileSize(filePath).catch(() => file.size)
          : (bytes?.byteLength ?? file.size);
        this.localFiles.register({
          noteId: localId,
          docType: 'pdf',
          fileName: file.name,
          ...(filePath ? { filePath } : {}),
          fileHandle,
          lastModified: file.lastModified,
          dirty: false,
          ...(bytes ? { bytes } : {}),
        });
        this.localFiles.upsertRecent({
          id: localId,
          title: baseTitle,
          docType: 'pdf',
          fileName: file.name,
          ...(filePath ? { filePath } : {}),
          sizeBytes: sizeBytes || undefined,
          space: path,
          updatedAt: new Date().toISOString(),
          source: 'disk',
        });
        const localNote: Note = {
          _id: localId,
          userId: 'local',
          title: baseTitle,
          space: path,
          blocks: [],
          tags: [],
          docType: 'pdf',
          docData: pdfDocData,
        };
        this.notes.openLocalNote(localNote);
        onCreated?.(localNote);
        return;
      }
      const created = await firstValueFrom(this.notes.createNote(baseTitle, path, 'pdf'));
      let binary = '';
      const safeBytes = bytes ?? new Uint8Array(0);
      for (let i = 0; i < safeBytes.length; i += 0x8000) {
        binary += String.fromCharCode(...safeBytes.subarray(i, i + 0x8000));
      }
      const fullData = { ...pdfDocData, pdfBase64: btoa(binary) };
      this.notes.updateDocData(fullData, created._id);
      onCreated?.({ ...created, docData: fullData });
      return;
    }

    if (docType === 'doc') {
      const { DocxParserService } = await import('../../editor/pure-doc-editor/services/docx-parser.service');
      const parser = new DocxParserService();
      const parsed = await parser.parseDocxFile(file);
      const docData = {
        v: 2 as const,
        docTitle: parsed.title || baseTitle,
        pages: parsed.pages,
        layoutConfig: parsed.detectedLayout,
        viewMode: 'print' as const,
      };
      if (localOnly) {
        const localId = `local-doc-${crypto.randomUUID()}`;
        this.localFiles.register({
          noteId: localId,
          docType: 'doc',
          fileName: file.name,
          ...(filePath ? { filePath } : {}),
          fileHandle,
          lastModified: file.lastModified,
          dirty: false,
        });
        this.localFiles.upsertRecent({
          id: localId,
          title: baseTitle,
          docType: 'doc',
          fileName: file.name,
          ...(filePath ? { filePath } : {}),
          sizeBytes: file.size || undefined,
          space: path,
          updatedAt: new Date().toISOString(),
          source: 'disk',
        });
        const localNote: Note = {
          _id: localId,
          userId: 'local',
          title: baseTitle,
          space: path,
          blocks: [],
          tags: [],
          docType: 'doc',
          docData,
        };
        this.notes.openLocalNote(localNote);
        onCreated?.(localNote);
        return;
      }
      const created = await firstValueFrom(this.notes.createNote(baseTitle, path, 'doc'));
      this.notes.updateDocData(docData, created._id);
      onCreated?.({ ...created, docData });
      return;
    }

    const { importXlsxWorkbook } = await import('../../editor/pure-sheet-editor/services/xlsx-import');
    const sheets = await importXlsxWorkbook(await file.arrayBuffer(), []);
    const sheetDocData = {
      sheets,
      activeSheetId: sheets[0]?.id || 'sheet-1',
    };
    if (localOnly) {
      const localId = `local-sheet-${crypto.randomUUID()}`;
      this.localFiles.register({
        noteId: localId,
        docType: 'sheet',
        fileName: file.name,
        ...(filePath ? { filePath } : {}),
        fileHandle,
        lastModified: file.lastModified,
        dirty: false,
      });
      this.localFiles.upsertRecent({
        id: localId,
        title: baseTitle,
        docType: 'sheet',
        fileName: file.name,
        ...(filePath ? { filePath } : {}),
        sizeBytes: file.size || undefined,
        space: path,
        updatedAt: new Date().toISOString(),
        source: 'disk',
      });
      const localNote: Note = {
        _id: localId,
        userId: 'local',
        title: baseTitle,
        space: path,
        blocks: [],
        tags: [],
        docType: 'sheet',
        docData: sheetDocData,
      };
      this.notes.openLocalNote(localNote);
      onCreated?.(localNote);
      return;
    }
    const created = await firstValueFrom(this.notes.createNote(baseTitle, path, 'sheet'));
    this.notes.updateDocData(sheetDocData, created._id);
    onCreated?.({ ...created, docData: sheetDocData });
  }

  private documentName(
    type: DocType,
    path: string,
    onCreated?: (note: Note) => void,
    local = false,
  ): DialogRequest {
    return {
      kind: 'input', title: this.text('Nombre del documento', 'Document name'), icon: 'file-text',
      step: this.text('Paso 2 de 2 · Nombre', 'Step 2 of 2 · Name'),
      message: `${this.i18n.t(`doc_type.${type}_title`)} · ${path}`,
      label: this.text('Nombre', 'Name'), placeholder: this.text('Escribe un nombre…', 'Enter a name…'),
      requiredMessage: this.text('Escribe un nombre para el documento.', 'Enter a document name.'),
      submitLabel: this.text('Crear documento', 'Create document'),
      errorMessage: this.text('No se pudo crear el documento. Inténtalo de nuevo.', 'Could not create the document. Try again.'),
      back: () => this.documentTypes(path, onCreated, local),
      onSubmit: async (name) => {
        if (local) {
          const note = this.createLocalDocument(type, name, path);
          onCreated?.(note);
          return;
        }
        const note = await firstValueFrom(this.notes.createNote(name, path, type));
        onCreated?.(note);
      },
    };
  }

  private createLocalDocument(type: DocType, name: string, path: string, templateId?: string): Note {
    const docData =
      type === 'doc' && templateId
        ? {
            v: 2 as const,
            docTitle: name,
            activeTemplateId: templateId,
            pages: [{ id: 'page-1', html: '<p><br></p>' }],
            viewMode: 'print' as const,
          }
        : undefined;
    const note = this.notes.createLocalNote({ title: name, space: path, docType: type, docData });
    const extension =
      type === 'doc'
        ? 'docx'
        : type === 'sheet'
          ? 'xlsx'
          : type === 'pdf'
            ? 'pdf'
            : type === 'latex'
              ? 'tex'
              : 'weave.json';
    const safeName = (note.title || 'documento').replace(/[\\/:*?"<>|]+/g, '-').trim() || 'documento';
    this.localFiles.register({
      noteId: note._id,
      docType: type,
      fileName: `${safeName}.${extension}`,
      fileHandle: null,
      lastModified: Date.now(),
      dirty: false,
    });
    return note;
  }

  createDirectory(parent: Space | null = null, onCreated?: (space: Space) => void): void {
    this.dialogs.open({
      kind: 'input', title: this.text(parent ? 'Crear subdirectorio' : 'Crear directorio', parent ? 'Create subdirectory' : 'Create directory'), icon: 'folder',
      message: parent ? (parent.path || parent.name) : this.text('Directorio principal del espacio de trabajo.', 'Root directory in the workspace.'),
      label: this.text('Nombre del directorio', 'Directory name'), submitLabel: this.text('Crear directorio', 'Create directory'),
      requiredMessage: this.text('Escribe un nombre para el directorio.', 'Enter a directory name.'),
      validate: (name) => this.validateDirectoryName(name),
      errorMessage: this.text('No se pudo crear el directorio. Inténtalo de nuevo.', 'Could not create the directory. Try again.'),
      onSubmit: async (name) => {
        const created = await firstValueFrom(this.spaces.createSpace(name, parent?.color || 'indigo', parent?._id ?? null));
        onCreated?.(created);
      },
    });
  }

  renameDirectory(space: Space, onRenamed?: (space: Space) => void): void {
    this.dialogs.open({
      kind: 'input', title: this.text('Renombrar directorio', 'Rename directory'), icon: 'pen',
      message: space.path || space.name, initialValue: space.name, label: this.text('Nuevo nombre', 'New name'),
      submitLabel: this.text('Guardar nombre', 'Save name'),
      validate: (name) => this.validateDirectoryName(name),
      onSubmit: async (name) => {
        if (name === space.name) return;
        const updated = await firstValueFrom(this.spaces.updateSpace(space._id, name)); onRenamed?.(updated);
      },
    });
  }

  deleteDocument(note: NoteSummary): void {
    this.dialogs.open({
      kind: 'confirm', title: this.text('Eliminar documento', 'Delete document'), icon: 'trash', destructive: true,
      message: this.text(`¿Eliminar “${note.title}”? Esta acción no se puede deshacer.`, `Delete “${note.title}”? This action cannot be undone.`),
      submitLabel: this.text('Eliminar documento', 'Delete document'),
      errorMessage: this.text('No se pudo eliminar el documento. Inténtalo de nuevo.', 'Could not delete the document. Try again.'),
      onSubmit: async () => { await firstValueFrom(this.notes.deleteNote(note._id)); },
    });
  }

  deleteDirectory(space: Space, onDeleted?: () => void): void {
    this.dialogs.open({
      kind: 'confirm', title: this.text('Eliminar directorio', 'Delete directory'), icon: 'trash', destructive: true,
      message: this.text(`¿Eliminar “${space.name}” y sus subdirectorios? Esta acción no se puede deshacer.`, `Delete “${space.name}” and its subdirectories? This action cannot be undone.`),
      submitLabel: this.text('Eliminar directorio', 'Delete directory'),
      errorMessage: this.text('No se pudo eliminar el directorio. Inténtalo de nuevo.', 'Could not delete the directory. Try again.'),
      onSubmit: async () => { await firstValueFrom(this.spaces.deleteSpace(space._id)); onDeleted?.(); },
    });
  }

  private validateDirectoryName(name: string): string | null {
    return /[/\\]/.test(name) ? this.text('El nombre no puede contener / ni \\.', 'The name cannot contain / or \\.') : null;
  }
}
