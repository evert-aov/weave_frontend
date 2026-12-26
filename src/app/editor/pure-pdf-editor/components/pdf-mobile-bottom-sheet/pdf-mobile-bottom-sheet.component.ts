import { ChangeDetectionStrategy, Component, inject, input, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import type { PurePdfEditorComponent } from '../../pure-pdf-editor.component';
import type { PdfRibbonTab } from '../../models/pdf-document.model';
import { MobileBottomSheetComponent, MobileSheetState } from '../../../../shared/components/mobile';
import { IconComponent } from '../../../../shared/components/icon/icon.component';
import { AiService } from '../../../../core/services/ai.service';
import { I18nService } from '../../../../core/services/i18n.service';
import { ViewportService } from '../../../../core/services/viewport.service';

/**
 * Bottom sheet móvil dedicado para el editor de PDF.
 * Replica el diseño compacto de Word/Excel: selector de sección con menú desplegable,
 * botón IA, búsqueda, herramientas por pestaña y barra de una sola fila al abrir el teclado.
 */
@Component({
  selector: 'app-pdf-mobile-bottom-sheet',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '[class.pmbs-keyboard-mode]': 'viewport.keyboardOpen()',
  },
  imports: [CommonModule, MobileBottomSheetComponent, IconComponent],
  template: `
    @let ed = editor();
    @let tab = ed.activeTab();

    <app-mobile-bottom-sheet
      [title]="tabLabel(tab)"
      [state]="sheetState()"
      [showTitleChevron]="true"
      [titleMenuOpen]="tabPickerOpen()"
      (stateChange)="sheetState.set($event)"
      (titleClick)="toggleTabPicker()"
      (aiClick)="aiService.toggleSidebar()"
      (searchClick)="ed.openSearch()"
      (mousedown)="onSheetMouseDown($event)"
      [showAiButton]="true"
      [showSearchButton]="true"
      ariaLabel="Herramientas de PDF"
    >
      @if (tabPickerOpen()) {
        <div sheetTitleMenu class="pmbs-tab-menu" role="menu">
          @for (item of ed.pdfRibbonTabs(); track item.id) {
            <button
              type="button"
              role="menuitem"
              class="pmbs-tab-menu-item"
              [class.active]="tab === item.id"
              (click)="selectTabFromMenu(item.id)"
            >
              <span>{{ item.label }}</span>
              @if (tab === item.id) {
                <app-icon name="check" [size]="13"></app-icon>
              }
            </button>
          }
        </div>
      }

      @if (tab === 'home') {
        <div class="pmbs-row">
          <button type="button" class="pmbs-chip" [class.active]="ed.activeTool() === 'select'" (click)="ed.setActiveTool('select')"><app-icon name="pen" [size]="14"></app-icon><span>{{ ed.t('pdf.action.select') }}</span></button>
          <button type="button" class="pmbs-chip" [class.active]="ed.activeTool() === 'select-text'" (click)="ed.setActiveTool('select-text')"><app-icon name="text" [size]="14"></app-icon><span>{{ ed.t('pdf.action.select_text') }}</span></button>
          <button type="button" class="pmbs-chip" [class.active]="ed.activeTool() === 'hand'" (click)="ed.setActiveTool('hand')"><app-icon name="move" [size]="14"></app-icon><span>{{ ed.t('pdf.action.hand') }}</span></button>
          <button type="button" class="pmbs-chip" [class.active]="ed.activeTool() === 'edit-text'" (click)="ed.setActiveTool('edit-text')"><app-icon name="type" [size]="14"></app-icon><span>{{ ed.t('pdf.action.add_text') }}</span></button>
          <button type="button" class="pmbs-chip danger" [disabled]="!ed.selectedTextBlock()" (click)="ed.deleteSelectedTextBlock()"><app-icon name="trash" [size]="14"></app-icon><span>{{ ed.t('pdf.action.delete') }}</span></button>
        </div>
      } @else if (tab === 'file') {
        <div class="pmbs-grid">
          <button type="button" class="pmbs-chip" [disabled]="ed.isBusy()" (click)="ed.saveDocument()"><app-icon name="save" [size]="14"></app-icon><span>{{ ed.t('pdf.top.save') }}</span></button>
          <button type="button" class="pmbs-chip" [disabled]="ed.isBusy()" (click)="ed.downloadPdf()"><app-icon name="pdf" [size]="14"></app-icon><span>{{ ed.t('pdf.action.download_pdf') }}</span></button>
          <button type="button" class="pmbs-chip" [disabled]="ed.isBusy()" (click)="ed.createPdfFromAnyFile()"><app-icon name="upload" [size]="14"></app-icon><span>{{ ed.t('pdf.action.create_pdf') }}</span></button>
          <button type="button" class="pmbs-chip" [disabled]="ed.isBusy()" (click)="ed.mergeAnotherPdf()"><app-icon name="folder-input" [size]="14"></app-icon><span>{{ ed.t('pdf.action.merge') }}</span></button>
          <button type="button" class="pmbs-chip" [disabled]="ed.isBusy()" (click)="ed.exportConverted('docx')"><app-icon name="file-text" [size]="14"></app-icon><span>{{ ed.t('pdf.action.to_word') }}</span></button>
          <button type="button" class="pmbs-chip" [disabled]="ed.isBusy()" (click)="ed.exportConverted('html')"><app-icon name="code" [size]="14"></app-icon><span>{{ ed.t('pdf.action.to_html') }}</span></button>
          <button type="button" class="pmbs-chip" [disabled]="ed.isBusy()" (click)="ed.exportConverted('png')"><app-icon name="image" [size]="14"></app-icon><span>{{ ed.t('pdf.action.to_png') }}</span></button>
          <button type="button" class="pmbs-chip" [disabled]="ed.isBusy()" (click)="ed.compressDocument()"><app-icon name="archive" [size]="14"></app-icon><span>{{ ed.t('pdf.action.compress') }}</span></button>
        </div>
      } @else if (tab === 'edit') {
        <div class="pmbs-grid">
          <button type="button" class="pmbs-chip" (click)="ed.addBlankPage()"><app-icon name="plus" [size]="14"></app-icon><span>{{ ed.t('pdf.action.new_page') }}</span></button>
          <button type="button" class="pmbs-chip" (click)="ed.duplicateCurrentPage()"><app-icon name="file-text" [size]="14"></app-icon><span>{{ ed.t('pdf.action.duplicate_page') }}</span></button>
          <button type="button" class="pmbs-chip" (click)="ed.insertOrReplaceImage(false)"><app-icon name="image" [size]="14"></app-icon><span>{{ ed.t('pdf.action.image') }}</span></button>
          <button type="button" class="pmbs-chip" (click)="ed.addLinkToPage()"><app-icon name="link" [size]="14"></app-icon><span>{{ ed.t('pdf.action.add_link') }}</span></button>
          <button type="button" class="pmbs-chip" (click)="ed.runOcrCurrentPage()"><app-icon name="file-text" [size]="14"></app-icon><span>{{ ed.t('pdf.action.ocr_page') }}</span></button>
        </div>
      } @else if (tab === 'design') {
        <div class="pmbs-grid">
          <button type="button" class="pmbs-chip" (click)="ed.toggleRibbonMenu('watermark', $event)"><app-icon name="file" [size]="14"></app-icon><span>{{ ed.t('pdf.label.watermark') }}</span></button>
          <button type="button" class="pmbs-chip" (click)="ed.toggleRibbonMenu('page-color', $event)"><app-icon name="palette" [size]="14"></app-icon><span>{{ ed.t('pdf.label.page_color') }}</span></button>
          <button type="button" class="pmbs-chip" (click)="ed.toggleRibbonMenu('page-borders', $event)"><app-icon name="grid" [size]="14"></app-icon><span>{{ ed.t('pdf.label.page_borders') }}</span></button>
        </div>
      } @else if (tab === 'pages') {
        <div class="pmbs-grid">
          <button type="button" class="pmbs-chip" (click)="ed.rotateCurrentPage(-90)"><app-icon name="rotate-ccw" [size]="14"></app-icon><span>{{ ed.t('pdf.action.rotate_left') }}</span></button>
          <button type="button" class="pmbs-chip" (click)="ed.rotateCurrentPage(90)"><app-icon name="refresh" [size]="14"></app-icon><span>{{ ed.t('pdf.action.rotate_right') }}</span></button>
          <button type="button" class="pmbs-chip" (click)="ed.cropCurrentPageMargins(18)"><app-icon name="sliders" [size]="14"></app-icon><span>{{ ed.t('pdf.action.crop') }}</span></button>
          <button type="button" class="pmbs-chip" (click)="ed.mergeAnotherPdf()"><app-icon name="folder-input" [size]="14"></app-icon><span>{{ ed.t('pdf.action.merge') }}</span></button>
          <button type="button" class="pmbs-chip" (click)="ed.splitPdfHere()"><app-icon name="columns" [size]="14"></app-icon><span>{{ ed.t('pdf.action.split_here') }}</span></button>
          <button type="button" class="pmbs-chip" (click)="ed.extractCurrentPage()"><app-icon name="download" [size]="14"></app-icon><span>{{ ed.t('pdf.action.extract') }}</span></button>
          <button type="button" class="pmbs-chip danger" (click)="ed.deleteCurrentPage()"><app-icon name="trash" [size]="14"></app-icon><span>{{ ed.t('pdf.action.delete') }}</span></button>
        </div>
      } @else if (tab === 'review') {
        <div class="pmbs-grid">
          <button type="button" class="pmbs-chip" [class.active]="ed.activeTool() === 'select'" (click)="ed.setActiveTool('select')"><app-icon name="move" [size]="14"></app-icon><span>{{ ed.t('pdf.action.select_ann') }}</span></button>
          <button type="button" class="pmbs-chip" [class.active]="ed.activeTool() === 'highlight'" (click)="ed.activeTool.set('highlight')"><app-icon name="brush" [size]="14"></app-icon><span>{{ ed.t('pdf.action.highlight') }}</span></button>
          <button type="button" class="pmbs-chip" [class.active]="ed.activeTool() === 'draw'" (click)="ed.activeTool.set('draw')"><app-icon name="pen" [size]="14"></app-icon><span>{{ ed.t('pdf.action.draw') }}</span></button>
          <button type="button" class="pmbs-chip" [class.active]="ed.activeTool() === 'sticky'" (click)="ed.activeTool.set('sticky')"><app-icon name="comment" [size]="14"></app-icon><span>{{ ed.t('pdf.action.note') }}</span></button>
          <button type="button" class="pmbs-chip" [class.active]="ed.activeTool() === 'stamp'" (click)="ed.activeTool.set('stamp')"><app-icon name="check-circle" [size]="14"></app-icon><span>{{ ed.t('pdf.action.place_stamp') }}</span></button>
          <button type="button" class="pmbs-chip" (click)="ed.compareWithPdfFile()"><app-icon name="search" [size]="14"></app-icon><span>{{ ed.t('pdf.action.compare_pdf') }}</span></button>
          <button type="button" class="pmbs-chip danger" [disabled]="!ed.selectedAnnotation()" (click)="ed.deleteSelectedAnnotation()"><app-icon name="trash" [size]="14"></app-icon><span>{{ ed.t('pdf.action.delete') }}</span></button>
        </div>
      } @else if (tab === 'view') {
        <div class="pmbs-row">
          <button type="button" class="pmbs-chip" [class.active]="ed.zenMode()" (click)="ed.toggleZenMode()"><app-icon name="eye" [size]="14"></app-icon><span>{{ ed.t('pdf.action.zen_mode') }}</span></button>
          <button type="button" class="pmbs-chip" [class.active]="ed.viewMode() === 'scroll'" (click)="ed.setViewMode(ed.viewMode() === 'scroll' ? 'single' : 'scroll')">
            <span>{{ ed.viewMode() === 'scroll' ? ed.t('pdf.action.continuous_long') : ed.t('pdf.action.single_page') }}</span>
          </button>
          <button type="button" class="pmbs-chip" [class.active]="ed.thumbsOpen()" (click)="ed.thumbsOpen.update(v => !v)"><app-icon name="panel" [size]="14"></app-icon><span>{{ ed.t('pdf.top.index') }}</span></button>
          <button type="button" class="pmbs-chip" (click)="ed.fitToWidth()"><app-icon name="maximize" [size]="14"></app-icon><span>{{ ed.t('pdf.action.fit') }}</span></button>
          <button type="button" class="pmbs-chip" (click)="ed.setZoom(Math.max(0.4, ed.zoom() - 0.15))"><app-icon name="zoom-out" [size]="14"></app-icon><span>−</span></button>
          <button type="button" class="pmbs-chip" (click)="ed.setZoom(Math.min(4, ed.zoom() + 0.15))"><app-icon name="zoom-in" [size]="14"></app-icon><span>+</span></button>
        </div>
      }
    </app-mobile-bottom-sheet>
  `,
  styles: `
    :host {
      display: block;
      width: 100%;
      flex-shrink: 0;
    }
    .pmbs-row {
      display: flex;
      align-items: center;
      gap: 6px;
      overflow-x: auto;
      padding: 2px 0;
      scrollbar-width: none;
    }
    .pmbs-row::-webkit-scrollbar {
      display: none;
    }
    .pmbs-grid {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      padding: 2px 0 4px;
    }
    :host(.pmbs-keyboard-mode) .pmbs-row,
    :host(.pmbs-keyboard-mode) .pmbs-grid {
      display: contents;
    }
    .pmbs-chip {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      height: 34px;
      padding: 0 11px;
      border-radius: 8px;
      border: 1px solid var(--border);
      background: var(--bg);
      color: var(--text);
      font-size: 12px;
      font-weight: 500;
      white-space: nowrap;
      flex-shrink: 0;
      transition: background-color 120ms ease, border-color 120ms ease, color 120ms ease;
    }
    .pmbs-chip:hover:not(:disabled) {
      background: var(--soft);
    }
    .pmbs-chip:disabled {
      opacity: 0.4;
      cursor: default;
    }
    .pmbs-chip.active {
      background: var(--accent-soft);
      border-color: var(--accent);
      color: var(--accent);
      font-weight: 600;
    }
    .pmbs-chip.danger {
      color: #dc2626;
      border-color: color-mix(in srgb, #dc2626 30%, var(--border));
    }
    .pmbs-tab-menu {
      position: absolute;
      left: 0;
      bottom: calc(100% + 8px);
      z-index: 65;
      min-width: 176px;
      max-height: 48dvh;
      overflow-y: auto;
      display: flex;
      flex-direction: column;
      gap: 2px;
      padding: 6px;
      border-radius: 12px;
      border: 1px solid var(--border-strong);
      background: var(--bg);
      box-shadow: 0 10px 25px -5px rgb(0 0 0 / 18%);
    }
    .pmbs-tab-menu-item {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 8px 10px;
      border-radius: 8px;
      font-size: 13px;
      font-weight: 500;
      color: var(--text);
      text-align: left;
    }
    .pmbs-tab-menu-item:hover {
      background: var(--soft);
    }
    .pmbs-tab-menu-item.active {
      background: var(--accent-soft);
      color: var(--accent);
      font-weight: 600;
    }
  `,
})
export class PdfMobileBottomSheetComponent {
  readonly editor = input.required<PurePdfEditorComponent>();
  readonly aiService = inject(AiService);
  readonly i18n = inject(I18nService);
  readonly viewport = inject(ViewportService);
  readonly Math = Math;

  readonly sheetState = signal<MobileSheetState>('half');
  readonly tabPickerOpen = signal<boolean>(false);

  tabLabel(tab: PdfRibbonTab): string {
    const match = this.editor().pdfRibbonTabs().find((t) => t.id === tab);
    return match ? match.label : tab;
  }

  toggleTabPicker(): void {
    this.tabPickerOpen.update((v) => !v);
  }

  selectTabFromMenu(tab: PdfRibbonTab): void {
    this.editor().activeTab.set(tab);
    this.tabPickerOpen.set(false);
    if (this.sheetState() === 'collapsed') {
      this.sheetState.set('half');
    }
  }

  onSheetMouseDown(event: MouseEvent): void {
    const target = event.target as HTMLElement | null;
    if (target && (target.tagName === 'SELECT' || target.tagName === 'INPUT' || target.closest('select, input'))) {
      return;
    }
    event.preventDefault();
  }
}
