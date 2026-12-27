import {
  Component,
  DestroyRef,
  Input,
  OnChanges,
  OnDestroy,
  SimpleChanges,
  ViewChild,
  effect,
  inject,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { Note } from '../../core/models/note.model';
import { AiDocumentService } from '../../core/services/ai-document.service';
import { AuthService } from '../../core/services/auth.service';
import { AuthSessionService } from '../../core/services/auth-session.service';
import { CollabPresenceService } from '../../core/services/collab-presence.service';
import { NotesService } from '../../core/services/notes.service';
import { I18nService } from '../../core/services/i18n.service';
import { ViewportService } from '../../core/services/viewport.service';
import { MobileEditorHeaderService } from '../../core/services/mobile-editor-header.service';
import {
  CanvasYjsAdapter,
  RemoteCanvasCursor,
  RemoteCanvasDragBox,
} from '../../core/collab/canvas-yjs-adapter';
import { DocumentExportBridgeService } from '../../export/services/document-export-bridge.service';
import { WeaveCanvasComponent } from './components/weave-canvas/weave-canvas.component';
import { CanvasSceneData, normalizeCanvasScene } from './engine/canvas-model';
import {
  applyCanvasOperations,
  buildCanvasControlSummary,
  parseCanvasControlOperations,
} from './engine/ai-canvas-control';

/**
 * Editor Especializado Puro: Lienzo de Dibujo / Pizarra (Canvas).
 * Impulsado por el motor HTML5 Canvas 2D nativo + colaboración Yjs/Awareness.
 */
@Component({
  selector: 'app-pure-canvas-editor',
  standalone: true,
  imports: [CommonModule, WeaveCanvasComponent],
  templateUrl: './pure-canvas-editor.component.html',
  styleUrls: ['./pure-canvas-editor.component.css'],
})
export class PureCanvasEditorComponent implements OnChanges, OnDestroy {
  @Input({ required: true }) note!: Note;
  @Input() readOnly = false;
  @Input() shareToken: string | null = null;
  @Input() collabUserName = '';
  @ViewChild(WeaveCanvasComponent) canvasComponent?: WeaveCanvasComponent;

  private readonly notesService = inject(NotesService);
  private readonly authSession = inject(AuthSessionService, { optional: true });
  private readonly authService = inject(AuthService, { optional: true });
  private readonly collabPresence = inject(CollabPresenceService, { optional: true });
  private readonly i18n = inject(I18nService, { optional: true });
  private readonly exportBridge = inject(DocumentExportBridgeService, { optional: true });
  private readonly aiDocuments = inject(AiDocumentService, { optional: true });
  private readonly viewport = inject(ViewportService);
  private readonly mobileHeader = inject(MobileEditorHeaderService, { optional: true });
  private readonly mobileHeaderToken = Symbol('pure-canvas-editor');
  private readonly destroyRef = inject(DestroyRef);

  readonly remoteCursors = signal<RemoteCanvasCursor[]>([]);
  readonly remoteDragBoxes = signal<RemoteCanvasDragBox[]>([]);

  private canvasCollab: CanvasYjsAdapter | null = null;
  private collabNoteId: string | null = null;

  constructor() {
    this.destroyRef.onDestroy(() => this.mobileHeader?.clear(this.mobileHeaderToken));
    effect(() => {
      if (!this.viewport.isMobile()) {
        this.mobileHeader?.clear(this.mobileHeaderToken);
        return;
      }
      const isEs = this.i18n?.currentLang() === 'es';
      const origin = this.note && this.notesService.isLocalNoteId(this.note._id)
        ? 'Local'
        : (isEs ? 'Nube' : 'Cloud');
      this.mobileHeader?.register(this.mobileHeaderToken, {
        subtitle: `${origin} • ${isEs ? 'Lienzo' : 'Canvas'}`,
        onUndo: () => this.canvasComponent?.undo(),
        onRedo: () => this.canvasComponent?.redo(),
      });
    });
    const unregisterExport = this.exportBridge?.register({
      owner: () => this.note?._id || undefined,
      strategies: () => [
        {
          format: 'png',
          label: this.i18n?.currentLang() === 'es' ? 'Imagen PNG' : 'PNG Image',
          description: this.i18n?.currentLang() === 'es'
            ? 'Renderiza todo el lienzo de dibujo vectorial a una imagen PNG de alta resolución.'
            : 'Renders the entire drawing canvas as a high-resolution PNG image.',
          extension: '.png',
          mimeType: 'image/png',
          icon: 'image',
          export: async () => { this.canvasComponent?.exportPng(); },
        },
      ],
    });
    if (unregisterExport) {
      this.destroyRef.onDestroy(unregisterExport);
    }
    const unregister = this.aiDocuments?.register({
      owner: () => this.note?._id || undefined,
      fields: () => {
        const scene = this.canvasComponent?.getSceneSnapshot() ?? this.note?.docData;
        return [{ id: 'canvas:control', text: buildCanvasControlSummary(scene) }];
      },
      apply: (changes) => {
        const scene = this.canvasComponent?.getSceneSnapshot() ?? this.note?.docData;
        let nextScene = scene;
        for (const [id, after] of changes) {
          if (id !== 'canvas:control') continue;
          const operations = parseCanvasControlOperations(after);
          nextScene = applyCanvasOperations(nextScene, operations);
        }
        if (!nextScene) return;
        if (this.canvasComponent) {
          this.canvasComponent.replaceSceneFromAi(nextScene as CanvasSceneData);
        } else {
          this.onSceneChange(nextScene as CanvasSceneData);
        }
      },
    });
    if (unregister) {
      this.destroyRef.onDestroy(unregister);
    }
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['note'] || changes['shareToken'] || changes['readOnly']) {
      this.setupCollab();
    }
  }

  ngOnDestroy(): void {
    this.teardownCollab();
  }

  private setupCollab(): void {
    const noteId = this.note?._id;
    if (!noteId || this.notesService.isLocalNoteId(noteId)) {
      this.teardownCollab();
      return;
    }
    const authToken = this.shareToken ? null : (this.authSession?.token() ?? null);
    if (!authToken && !this.shareToken) {
      this.teardownCollab();
      return;
    }
    if (this.collabNoteId === noteId && this.canvasCollab) return;

    this.teardownCollab();
    this.collabNoteId = noteId;
    const userName =
      this.collabUserName.trim() ||
      this.authService?.currentUser?.()?.name ||
      'Usuario';

    this.canvasCollab = new CanvasYjsAdapter(
      {
        noteId,
        authToken,
        getAuthToken: this.shareToken ? undefined : () => this.authSession?.token() ?? null,
        shareToken: this.shareToken,
        userName,
        readOnly: this.readOnly,
      },
      {
        onStatusChange: (status) => this.collabPresence?.updateStatus(noteId, status),
        onPeersChange: (peers) => this.collabPresence?.updatePeers(noteId, peers),
        onSynced: () => {
          const adapter = this.canvasCollab;
          if (!adapter || this.collabNoteId !== noteId) return;
          if (adapter.elementsMap.size === 0) {
            if (!this.readOnly) {
              const initial = normalizeCanvasScene(this.note?.docData);
              if (initial.elements.length > 0) {
                adapter.pushElements(initial.elements, initial.appState);
              }
            }
          } else {
            this.canvasComponent?.applyRemoteScene(
              adapter.readElements(),
              adapter.readAppState(),
            );
          }
        },
        onRemoteScene: (elements, appState) => {
          this.canvasComponent?.applyRemoteScene(elements, appState);
        },
        onRemoteAwareness: (cursors, dragBoxes) => {
          this.remoteCursors.set(cursors);
          this.remoteDragBoxes.set(dragBoxes);
        },
      },
    );
  }

  private teardownCollab(): void {
    const id = this.collabNoteId;
    if (this.canvasCollab) {
      this.canvasCollab.destroy();
      this.canvasCollab = null;
    }
    this.collabNoteId = null;
    this.remoteCursors.set([]);
    this.remoteDragBoxes.set([]);
    if (id) this.collabPresence?.clearSession(id);
  }

  onPointerWorldMove(pos: { x: number; y: number } | null): void {
    this.canvasCollab?.setLocalCursor(pos);
  }

  onDragBoxChange(box: { x: number; y: number; width: number; height: number; elementIds: string[] } | null): void {
    if (this.readOnly) return;
    this.canvasCollab?.setLocalDragBox(box);
  }

  onSceneChange(scene: CanvasSceneData): void {
    if (!this.note?._id) return;
    if (!this.readOnly && this.canvasCollab?.provider?.synced) {
      this.canvasCollab.pushElements(scene.elements, scene.appState);
    }
    if (!this.shareToken) {
      this.notesService.updateDocData(scene, this.note._id);
    }
  }
}
