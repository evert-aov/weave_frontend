import { firstValueFrom } from 'rxjs';
import { markDocumentSelection } from '../utils/document-selection';
import { applyInlineProperties, inlineProperties } from '../utils/home-editing';
import { clipboardTableHtml } from '../../../shared/utils/clipboard-table';
import { SmartArtItem } from '../models/word-insert.model';
import { DocFloatingArtwork } from '../models/word-document.model';
import type { CanvasSceneData } from '../../pure-canvas-editor/engine/canvas-model';
import type { DocumentCaptureBounds } from '../components/word-screenshot-overlay/word-screenshot-overlay.component';
import { ICON_SVG_PATHS } from '../constants/word-insert.constants';

import type { PureDocEditorComponent } from '../pure-doc-editor.component';
import type { WordEditorHooks } from './word-editor-hooks';

type WordMediaControllerHost = Pick<PureDocEditorComponent,
  | 'activePageIndex'
  | 'canvasEnabled'
  | 'checkAndPaginateOverflow'
  | 'commitPageDomToState'
  | 'copiedInlineStyle'
  | 'drawings'
  | 'editingLatexCode'
  | 'editingLatexElement'
  | 'executeCommand'
  | 'floatingArtwork'
  | 'formatPainterActive'
  | 'getPageBody'
  | 'headings'
  | 'iconsModalOpen'
  | 'imageFileInputRef'
  | 'insertHtmlAtCursorOrActivePage'
  | 'isReadMode'
  | 'latexModalOpen'
  | 'pages'
  | 'pushUndoSnapshot'
  | 'screenshotModeOpen'
  | 'selectedArtworkId'
  | 'smartArtModalOpen'
  | 'updateSelectionFormats'>;
type WordMediaControllerHooks = Pick<WordEditorHooks,
  | 'applyPendingScroll'
  | 'collectDocData'
  | 'finishDocumentMutation'
  | 'getActivePageElement'
  | 'imageStore'
  | 'lastInputTime'
  | 'latexRenderer'
  | 'liveBodies'
  | 'notesService'
  | 'pendingTypingStyle'
  | 'pushCanvasMetaHistory'
  | 'restoreSelection'
  | 'saveSelection'
  | 'scheduleAutoSave'
  | 'showToast'>;

/** Media behavior owned by one editor instance. */
export class WordMediaController {
  constructor(private readonly editor: WordMediaControllerHost, private readonly hooks: WordMediaControllerHooks) {}

  handleInsertImage(): void {
    this.hooks.saveSelection();
    this.editor.imageFileInputRef?.nativeElement.click();
  }

  async handleImageFileSelected(e: Event): Promise<void> {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      this.hooks.showToast('Por favor selecciona un archivo de imagen válido');
      return;
    }

    await this.uploadAndInsertImageFile(file);
  }

  async uploadAndInsertImageFile(file: File, pageIndex?: number): Promise<void> {
    const targetIdx = pageIndex ?? this.editor.activePageIndex();
    this.editor.activePageIndex.set(targetIdx);
    const isLocal = Boolean(this.hooks.notesService.isLocalNoteId?.(this.hooks.notesService.currentNote?.()?._id));
    this.hooks.showToast(isLocal ? 'Insertando imagen local...' : 'Subiendo imagen al servidor...');

    try {
      const displayUrl = isLocal
        ? await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result || ''));
            reader.onerror = () => reject(new Error('No se pudo leer la imagen local'));
            reader.readAsDataURL(file);
          })
        : this.hooks.imageStore.toDisplayUrl((await firstValueFrom(this.hooks.notesService.uploadImage(file))).url);

      const figureHtml = `<figure style="margin: 1.5rem auto; text-align: center; max-width: 100%;"><img src="${displayUrl}" alt="${file.name}" style="max-width: 100%; height: auto; border-radius: 6px; box-shadow: 0 1px 3px rgba(0,0,0,0.1); display: inline-block;" /><figcaption style="font-size: 0.8rem; color: #64748b; text-align: center; margin-top: 6px; font-style: italic;">Figura: ${file.name}</figcaption></figure><p><br/></p>`;

      this.hooks.restoreSelection();
      if (this.editor.canvasEnabled()) {
        this.editor.insertHtmlAtCursorOrActivePage(figureHtml);
        this.hooks.showToast(isLocal ? 'Imagen insertada localmente' : 'Imagen persistida físicamente en servidor con éxito');
        return;
      }

      this.insertHtmlIntoPage(figureHtml, targetIdx);
      this.hooks.showToast(isLocal ? 'Imagen insertada localmente' : 'Imagen persistida físicamente en servidor con éxito');
    } catch (err) {
      console.error('[PureDocEditor] Error subiendo imagen:', err);
      this.hooks.showToast(isLocal ? 'Error al leer la imagen local' : 'Error al subir la imagen al servidor');
    }
  }

  /** Inserta HTML en la selección activa de la página y sincroniza el estado del documento. */
  private insertHtmlIntoPage(html: string, targetIdx: number): void {
    const activeEl = this.editor.getPageBody(this.editor.pages()[targetIdx]?.id) || this.hooks.getActivePageElement();
    if (activeEl) {
      activeEl.focus();
      const sel = window.getSelection();
      if (sel && sel.rangeCount > 0 && activeEl.contains(sel.anchorNode)) {
        document.execCommand('insertHTML', false, html);
      } else {
        activeEl.insertAdjacentHTML('beforeend', html);
      }
      this.editor.commitPageDomToState(targetIdx);
      this.editor.checkAndPaginateOverflow(targetIdx);
      this.hooks.scheduleAutoSave(this.hooks.collectDocData());
    } else {
      this.editor.insertHtmlAtCursorOrActivePage(html);
    }
  }

  /**
   * Re-aloja en el servidor toda imagen (`<img src="...">`) pegada vía HTML para crear
   * un archivo físico propio en la nota actual en lugar de compartir URLs externas o de otro usuario.
   */
  private async rehostPastedHtmlImages(rawHtml: string, pageIndex: number): Promise<void> {
    const container = document.createElement('div');
    container.innerHTML = rawHtml;
    const imgs = Array.from(container.querySelectorAll('img'));
    if (!imgs.length) return;

    this.hooks.saveSelection();
    this.hooks.showToast('Guardando copia física de imagen pegada...');
    let uploadedCount = 0;

    for (const img of imgs) {
      const src = img.getAttribute('src')?.trim() || '';
      if (!src) continue;
      try {
        const resolved = new URL(src, document.baseURI);
        if (!['http:', 'https:', 'data:', 'blob:'].includes(resolved.protocol)) continue;
        const response = await fetch(resolved.href, {
          credentials: resolved.origin === location.origin ? 'same-origin' : 'omit',
        });
        if (!response.ok) continue;
        const blob = await response.blob();
        if (!blob.type.startsWith('image/')) continue;
        const ext = blob.type.split('/')[1]?.split('+')[0] || 'png';
        const file = new File([blob], `pasted-image.${ext}`, { type: blob.type });
        const uploaded = await firstValueFrom(this.hooks.notesService.uploadImage(file));
        img.setAttribute('src', this.hooks.imageStore.toDisplayUrl(uploaded.url));
        uploadedCount++;
      } catch {
        // Si falla (ej. CORS externo), conserva el src original para no perder la figura.
      }
    }

    this.hooks.restoreSelection();
    this.insertHtmlIntoPage(container.innerHTML, pageIndex);
    if (uploadedCount > 0) {
      this.hooks.showToast('Imagen persistida físicamente en servidor con éxito');
    }
  }

  async onPagePaste(e: ClipboardEvent, pageIndex: number): Promise<void> {
    if (this.editor.isReadMode()) return;
    const clipboard = e.clipboardData;
    const rawHtml = clipboard?.getData('text/html') ?? '';
    const html = clipboardTableHtml(rawHtml, clipboard?.getData('text/plain') ?? '');
    if (html) {
      e.preventDefault();
      this.editor.activePageIndex.set(pageIndex);
      // Antes de mirar imágenes: Excel/Word pueden incluir una vista previa de la misma tabla.
      this.editor.executeCommand('insertHTML', html + (/<\/table>\s*$/i.test(html) ? '<p><br></p>' : ''));
      return;
    }
    const items = e.clipboardData?.items;
    if (items) {
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        if (item.type.startsWith('image/')) {
          e.preventDefault();
          const file = item.getAsFile();
          if (file) {
            this.editor.activePageIndex.set(pageIndex);
            await this.uploadAndInsertImageFile(file, pageIndex);
          }
          return;
        }
      }
    }
    if (/<img\b/i.test(rawHtml)) {
      e.preventDefault();
      this.editor.activePageIndex.set(pageIndex);
      await this.rehostPastedHtmlImages(rawHtml, pageIndex);
    }
  }

  onPageDragOver(e: DragEvent): void {
    if (e.dataTransfer?.types?.includes('Files')) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
    }
  }

  async onPageDrop(e: DragEvent, pageIndex: number): Promise<void> {
    const files = e.dataTransfer?.files;
    if (!files || files.length === 0) return;

    const imageFiles = Array.from(files).filter(file => file.type.startsWith('image/'));
    if (!imageFiles.length) return;
    e.preventDefault();
    this.editor.activePageIndex.set(pageIndex);
    for (const file of imageFiles) {
      await this.uploadAndInsertImageFile(file, pageIndex);
    }
  }

  private pushArtworkUndoSnapshot(): void {
    if (this.editor.canvasEnabled()) {
      this.hooks.pushCanvasMetaHistory?.();
    } else {
      this.editor.pushUndoSnapshot();
    }
  }

  handleInsertShape(shapeId: string): void {
    if (this.editor.isReadMode() || !shapeId) return;
    this.pushArtworkUndoSnapshot();
    const pageIndex = Math.max(0, Math.min(this.editor.activePageIndex(), Math.max(0, this.editor.pages().length - 1)));
    const countOnPage = this.editor.floatingArtwork().filter(a => a.pageIndex === pageIndex).length;
    const cascade = (countOnPage % 6) * 20;
    const item: DocFloatingArtwork = {
      id: `artwork-${typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`}`,
      kind: 'shape',
      itemId: shapeId,
      pageIndex,
      x: 100 + cascade,
      y: 100 + cascade,
      width: 160,
      height: 100,
    };
    this.editor.floatingArtwork.set([...this.editor.floatingArtwork(), item]);
    this.editor.selectedArtworkId.set(item.id);
    this.hooks.scheduleAutoSave(this.hooks.collectDocData());
    this.hooks.showToast('Forma insertada');
  }

  handleSaveDrawing(
    payload: { scene: CanvasSceneData; width: number; height: number },
    editingTarget: { drawingId: string; nodeId?: string } | null = null,
    resizeDrawingNode?: (nodeId: string, width: number, height: number) => void,
  ): void {
    if (this.editor.isReadMode() || !payload.scene?.elements?.length) return;
    const clonedScene: CanvasSceneData = JSON.parse(JSON.stringify(payload.scene));
    if (editingTarget?.drawingId) {
      this.pushArtworkUndoSnapshot();
      this.editor.drawings.set({
        ...this.editor.drawings(),
        [editingTarget.drawingId]: clonedScene,
      });
      if (editingTarget.nodeId && resizeDrawingNode) {
        resizeDrawingNode(editingTarget.nodeId, payload.width, payload.height);
      }
      this.hooks.scheduleAutoSave(this.hooks.collectDocData());
      this.hooks.showToast('Dibujo actualizado');
      return;
    }
    const drawingId = `drw-${typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`}`;
    this.editor.drawings.set({
      ...this.editor.drawings(),
      [drawingId]: clonedScene,
    });
    const drawingHtml = `<figure class="word-drawing-figure" style="margin: 12px auto; text-align: center; max-width: 100%;"><div class="word-canvas-drawing" data-drawing-id="${drawingId}" data-width="${payload.width}" data-height="${payload.height}" style="width: ${payload.width}px; height: ${payload.height}px; max-width: 100%; display: inline-block;"></div></figure><p><br/></p>`;
    this.hooks.restoreSelection();
    this.editor.insertHtmlAtCursorOrActivePage(drawingHtml);
    this.hooks.scheduleAutoSave(this.hooks.collectDocData());
    this.hooks.showToast('Dibujo insertado');
  }

  beginArtworkChange(): void {
    if (this.editor.isReadMode()) return;
    this.pushArtworkUndoSnapshot();
  }

  updateArtwork(id: string, geometry: Pick<DocFloatingArtwork, 'x' | 'y' | 'width' | 'height'>): void {
    if (this.editor.isReadMode()) return;
    this.editor.floatingArtwork.set(
      this.editor.floatingArtwork().map(item =>
        item.id === id ? { ...item, ...geometry } : item,
      ),
    );
  }

  finishArtworkChange(): void {
    if (this.editor.isReadMode()) return;
    this.hooks.scheduleAutoSave(this.hooks.collectDocData());
  }

  removeArtwork(id: string): void {
    if (this.editor.isReadMode()) return;
    if (!this.editor.floatingArtwork().some(item => item.id === id)) return;
    this.pushArtworkUndoSnapshot();
    this.editor.floatingArtwork.set(this.editor.floatingArtwork().filter(item => item.id !== id));
    if (this.editor.selectedArtworkId() === id) {
      this.editor.selectedArtworkId.set(null);
    }
    this.hooks.scheduleAutoSave(this.hooks.collectDocData());
  }

  handleInsertSmartArt(item: SmartArtItem): void {
    this.editor.smartArtModalOpen.set(false);
    this.editor.insertHtmlAtCursorOrActivePage(item.generateHtml());
    this.hooks.showToast(`SmartArt "${item.name}" insertado con éxito`);
  }

  handleInsertIcon(iconName: string): void {
    this.editor.iconsModalOpen.set(false);
    const svgPath = ICON_SVG_PATHS[iconName] || '<circle cx="12" cy="12" r="10"/><path d="m12 8v8m-4-4h8"/>';
    const iconHtml = `<span class="word-icon-inline" contenteditable="false"><svg class="word-doc-icon" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="#2563eb" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${svgPath}</svg></span>&nbsp;`;
    this.editor.insertHtmlAtCursorOrActivePage(iconHtml, true);
    this.hooks.showToast(`Icono "${iconName}" insertado`);
  }

  handleInsert3dModel(): void {
    const modelHtml = `
      <div class="word-3d-model-container" contenteditable="false" style="display:inline-block;margin:12px;padding:12px;background:#f8fafc;border:1px solid #cbd5e1;border-radius:10px;text-align:center;">
        <svg width="120" height="110" viewBox="0 0 120 110">
          <polygon points="60,10 110,35 60,60 10,35" fill="#93c5fd" stroke="#2563eb" stroke-width="2.5"/>
          <polygon points="10,35 60,60 60,105 10,80" fill="#60a5fa" stroke="#2563eb" stroke-width="2.5"/>
          <polygon points="110,35 60,60 60,105 110,80" fill="#2563eb" stroke="#1d4ed8" stroke-width="2.5"/>
        </svg>
        <div contenteditable="true" style="font-size:12px;font-weight:bold;color:#1e293b;margin-top:6px;outline:none;">[Modelo 3D Isométrico]</div>
      </div><p><br/></p>
    `;
    this.editor.insertHtmlAtCursorOrActivePage(modelHtml);
    this.hooks.showToast('Modelo 3D insertado');
  }

  handleInsertScreenshot(): void {
    if (this.editor.isReadMode()) return;
    this.hooks.saveSelection();
    this.editor.screenshotModeOpen.set(true);
  }

  async capturePanoramicScreenshot(bounds: DocumentCaptureBounds, scrollEl: HTMLElement | null): Promise<void> {
    this.editor.screenshotModeOpen.set(false);
    if (this.editor.isReadMode() || !scrollEl) return;

    const canvases = Array.from(scrollEl.querySelectorAll<HTMLCanvasElement>('canvas[data-canvas-page]'));
    if (!canvases.length) {
      this.hooks.showToast('No hay páginas renderizadas para capturar');
      return;
    }

    const scrollRect = scrollEl.getBoundingClientRect();
    const scrollLeft = scrollEl.scrollLeft;
    const scrollTop = scrollEl.scrollTop;
    const sourceDensities = canvases.map(c => {
      const r = c.getBoundingClientRect();
      return r.width > 0 && c.width > 0 ? c.width / r.width : 1;
    });
    const dpr = Math.min(4, Math.max(2, ...sourceDensities, (typeof window !== 'undefined' ? window.devicePixelRatio : 1) || 1));

    const outW = Math.max(1, Math.round(bounds.width * dpr));
    const outH = Math.max(1, Math.round(bounds.height * dpr));
    const offscreen = document.createElement('canvas');
    offscreen.width = outW;
    offscreen.height = outH;
    const ctx = offscreen.getContext('2d');
    if (!ctx) return;

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, outW, outH);

    let drewAny = false;
    const selRight = bounds.left + bounds.width;
    const selBottom = bounds.top + bounds.height;

    for (const pageCanvas of canvases) {
      const r = pageCanvas.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0 || pageCanvas.width <= 0 || pageCanvas.height <= 0) continue;
      const pLeft = r.left - scrollRect.left + scrollLeft;
      const pTop = r.top - scrollRect.top + scrollTop;
      const pRight = pLeft + r.width;
      const pBottom = pTop + r.height;

      const ixLeft = Math.max(bounds.left, pLeft);
      const ixTop = Math.max(bounds.top, pTop);
      const ixRight = Math.min(selRight, pRight);
      const ixBottom = Math.min(selBottom, pBottom);
      const ixW = ixRight - ixLeft;
      const ixH = ixBottom - ixTop;
      if (ixW <= 0 || ixH <= 0) continue;

      const scaleX = pageCanvas.width / r.width;
      const scaleY = pageCanvas.height / r.height;
      const sx = (ixLeft - pLeft) * scaleX;
      const sy = (ixTop - pTop) * scaleY;
      const sw = ixW * scaleX;
      const sh = ixH * scaleY;

      const dx = (ixLeft - bounds.left) * dpr;
      const dy = (ixTop - bounds.top) * dpr;
      const dw = ixW * dpr;
      const dh = ixH * dpr;

      ctx.drawImage(pageCanvas, sx, sy, sw, sh, dx, dy, dw, dh);
      drewAny = true;
    }

    if (!drewAny) {
      this.hooks.showToast('Selecciona un área dentro de las páginas del documento');
      return;
    }

    const blob = await new Promise<Blob | null>(resolve => offscreen.toBlob(resolve, 'image/png'));
    let copiedToClipboard = false;
    if (blob) {
      copiedToClipboard = await this.copyPngBlobToClipboard(blob);
      const file = new File([blob], `captura-documento-${Date.now()}.png`, { type: 'image/png' });
      try {
        await this.uploadAndInsertImageFile(file);
        if (copiedToClipboard) {
          this.hooks.showToast('Captura insertada y copiada al portapapeles');
        }
        return;
      } catch {
        // Fallback to inline data URL below if server upload is unavailable
      }
    }

    const dataUrl = offscreen.toDataURL('image/png');
    const displayW = Math.min(540, Math.round(bounds.width));
    const displayH = Math.max(24, Math.round((bounds.height / Math.max(1, bounds.width)) * displayW));
    const figureHtml = `<figure style="margin: 1.5rem auto; text-align: center; max-width: 100%;"><img src="${dataUrl}" alt="Captura del documento" width="${displayW}" height="${displayH}" style="width: ${displayW}px; height: ${displayH}px; max-width: 100%; border-radius: 6px; box-shadow: 0 1px 3px rgba(0,0,0,0.1); display: inline-block;" /></figure><p><br/></p>`;
    this.hooks.restoreSelection();
    this.editor.insertHtmlAtCursorOrActivePage(figureHtml);
    this.hooks.showToast(
      copiedToClipboard ? 'Captura insertada y copiada al portapapeles' : 'Captura de pantalla insertada',
    );
  }

  private async copyPngBlobToClipboard(blob: Blob): Promise<boolean> {
    if (typeof navigator === 'undefined' || !navigator.clipboard?.write || typeof ClipboardItem === 'undefined') {
      return false;
    }
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      return true;
    } catch {
      return false;
    }
  }

  handleEditorMouseUp(e: MouseEvent): void {
    this.hooks.lastInputTime = 0;
    this.hooks.pendingTypingStyle = null;
    const targetEl = e.target as HTMLElement | null;

    const latexBlockEl = targetEl?.closest('.word-latex-formula') as HTMLElement | null;
    if (latexBlockEl) {
      const encodedLatex = latexBlockEl.getAttribute('data-latex') || '';
      const decodedLatex = encodedLatex ? decodeURIComponent(encodedLatex) : '';
      this.editor.editingLatexElement.set(latexBlockEl);
      this.editor.editingLatexCode.set(decodedLatex);
      this.editor.latexModalOpen.set(true);
      return;
    }

    const tocEntryEl = targetEl?.closest('.word-toc-entry') as HTMLElement | null;
    if (tocEntryEl) {
      const targetHeadingId = tocEntryEl.getAttribute('data-toc-target-id');
      const targetPageAttr = tocEntryEl.getAttribute('data-toc-page');
      const liveHeading = this.editor.headings().find((h) => h.id === targetHeadingId);
      const targetPageIndex = liveHeading
        ? liveHeading.pageIndex
        : targetPageAttr !== null
        ? parseInt(targetPageAttr, 10)
        : 0;

      if (!isNaN(targetPageIndex)) {
        this.editor.activePageIndex.set(Math.max(0, Math.min(this.editor.pages().length - 1, targetPageIndex)));
        if (targetHeadingId) {
          this.hooks.applyPendingScroll(targetHeadingId);
        }
        this.hooks.showToast(
          `Navegando a "${liveHeading?.text || 'sección'}" en la Página ${targetPageIndex + 1}`
        );
        return;
      }
    }

    this.editor.updateSelectionFormats();
    if (this.editor.formatPainterActive() && this.editor.copiedInlineStyle()) {
      const copied = this.editor.copiedInlineStyle()!;
      const sel = window.getSelection();
      if (sel && !sel.isCollapsed) {
        this.editor.pushUndoSnapshot();
        markDocumentSelection(this.hooks.liveBodies());
        applyInlineProperties(this.hooks.liveBodies(), window.getSelection()!.getRangeAt(0), inlineProperties(copied));
        this.editor.formatPainterActive.set(false);
        this.editor.copiedInlineStyle.set(null);
        this.hooks.finishDocumentMutation();
        this.hooks.showToast('Formato aplicado');
      }
    }
  }

  handleInsertOrUpdateLatexFormula(latexCode: string): void {
    const preSnapshot = this.editor.pages().map((p) => ({
      ...p,
      html: this.editor.getPageBody(p.id)?.innerHTML ?? p.html,
    }));

    const editingEl = this.editor.editingLatexElement();
    if (editingEl) {
      this.editor.pushUndoSnapshot(preSnapshot);
      editingEl.setAttribute('data-latex', encodeURIComponent(latexCode.trim()));
      editingEl.innerHTML = this.hooks.latexRenderer.renderLatexToHtml(latexCode);
      this.editor.editingLatexElement.set(null);
      this.editor.editingLatexCode.set(undefined);
      this.editor.commitPageDomToState(this.editor.activePageIndex());
      this.editor.checkAndPaginateOverflow(this.editor.activePageIndex(), preSnapshot);
      this.hooks.showToast('Fórmula LaTeX actualizada en la página');
      return;
    }

    const activeEl = this.hooks.getActivePageElement();
    if (activeEl) {
      this.editor.pushUndoSnapshot(preSnapshot);
      activeEl.focus();
      const formulaHtml = this.hooks.latexRenderer.buildDocumentFormulaBlockHtml(latexCode);
      document.execCommand('insertHTML', false, formulaHtml);
      this.editor.commitPageDomToState(this.editor.activePageIndex());
      this.editor.checkAndPaginateOverflow(this.editor.activePageIndex(), preSnapshot);
      this.hooks.showToast(
        `Fórmula LaTeX insertada en la Página ${this.editor.activePageIndex() + 1} (haz clic sobre ella para editarla o eliminarla)`
      );
    }
  }

  handleDeleteExistingLatexFormula(): void {
    const editingEl = this.editor.editingLatexElement();
    if (!editingEl) return;
    this.editor.pushUndoSnapshot();
    editingEl.remove();
    this.editor.editingLatexElement.set(null);
    this.editor.editingLatexCode.set(undefined);
    this.editor.commitPageDomToState(this.editor.activePageIndex());
    this.hooks.showToast('Fórmula LaTeX eliminada del documento (Ctrl+Z para restaurar)');
  }

  openLatexModal(): void {
    this.editor.editingLatexElement.set(null);
    this.editor.editingLatexCode.set(undefined);
    this.editor.latexModalOpen.set(true);
  }

  onCloseLatexModal(): void {
    this.editor.latexModalOpen.set(false);
    this.editor.editingLatexElement.set(null);
    this.editor.editingLatexCode.set(undefined);
  }
}
