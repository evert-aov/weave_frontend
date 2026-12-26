import { ChangeDetectionStrategy, Component, inject, input, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import type { PureDocEditorComponent } from '../../pure-doc-editor.component';
import { FONT_FAMILIES, PAPER_FORMAT_PRESETS } from '../../constants/word-document.constants';
import { RibbonTab, PaperFormatId } from '../../models/word-document.model';
import { MobileBottomSheetComponent, MobileSheetState } from '../../../../shared/components/mobile';
import { IconComponent } from '../../../../shared/components/icon/icon.component';
import { AiService } from '../../../../core/services/ai.service';
import { I18nService } from '../../../../core/services/i18n.service';
import { ViewportService } from '../../../../core/services/viewport.service';

const TAB_LABELS: Record<RibbonTab, { es: string; en: string }> = {
  file: { es: 'Archivo', en: 'File' },
  home: { es: 'Inicio', en: 'Home' },
  insert: { es: 'Insertar', en: 'Insert' },
  table: { es: 'Tabla', en: 'Table' },
  image: { es: 'Imagen', en: 'Image' },
  styles: { es: 'Diseño', en: 'Design' },
  layout: { es: 'Disposición', en: 'Layout' },
  references: { es: 'Referencias', en: 'References' },
  review: { es: 'Revisar', en: 'Review' },
  view: { es: 'Vista', en: 'View' },
};

/**
 * Bottom sheet móvil dedicado para el editor Word.
 * Reproduce el diseño compacto de la vista móvil: selector de pestaña, chip IA,
 * filas de formato/párrafo, chips de estilos y chips de inserción rápida.
 */
@Component({
  selector: 'app-word-mobile-bottom-sheet',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '[class.wmbs-keyboard-mode]': 'viewport.keyboardOpen()',
  },
  imports: [CommonModule, FormsModule, MobileBottomSheetComponent, IconComponent],
  template: `
    @let ed = editor();
    @let fmt = ed.formats();
    @let isReadOnly = ed.isReadMode();
    @let hasTable = !isReadOnly && ed.activeTableCell() !== null;
    @let rawTab = ed.activeTab();
    @let tab = isReadOnly
      ? (rawTab === 'file' || rawTab === 'view' ? rawTab : 'view')
      : (rawTab === 'table' && !hasTable ? 'home' : rawTab);
    @let isEs = i18n.currentLang() === 'es';

    <app-mobile-bottom-sheet
      [title]="tabLabel(tab)"
      [state]="sheetState()"
      [showTitleChevron]="true"
      [titleMenuOpen]="tabPickerOpen()"
      (stateChange)="sheetState.set($event)"
      (titleClick)="toggleTabPicker()"
      (aiClick)="aiService.toggleSidebar()"
      (searchClick)="ed.searchMode.set(ed.searchMode() === 'find' ? null : 'find')"
      (mousedown)="onSheetMouseDown($event)"
      [showAiButton]="!isReadOnly"
      [showSearchButton]="true"
      ariaLabel="Herramientas de documento"
    >
      @if (tabPickerOpen()) {
        <div sheetTitleMenu class="wmbs-tab-menu" role="menu">
          @for (item of visibleTabs(hasTable, isReadOnly); track item) {
            <button
              type="button"
              role="menuitem"
              class="wmbs-tab-menu-item"
              [class.active]="tab === item"
              (click)="selectTabFromMenu(item)"
            >
              <span>{{ tabLabel(item) }}</span>
              @if (tab === item) {
                <app-icon name="check" [size]="13"></app-icon>
              }
            </button>
          }
        </div>
      }
      @if (tab === 'home') {
        <!-- Fila 1: Fuente, tamaño stepper y formato de carácter -->
        <div class="wmbs-row" (mousedown)="ed.rememberRibbonSelection()">
          <select
            class="wmbs-select"
            [ngModel]="activeFontValue(fmt.fontName)"
            (ngModelChange)="ed.onRibbonCommand({ command: 'fontName', value: $event })"
            aria-label="Fuente"
          >
            @if (!hasFontOption(fmt.fontName)) {
              <option [value]="fmt.fontName">{{ activeFontLabel(fmt.fontName) }}</option>
            }
            @for (font of fonts; track font.value) {
              <option [value]="font.value">{{ font.label }}</option>
            }
          </select>

          <div class="wmbs-stepper">
            <button type="button" class="wmbs-step-btn" (click)="stepFontSize(-1)" aria-label="Reducir tamaño">−</button>
            <span class="wmbs-step-val">{{ fmt.fontSize }} pt</span>
            <button type="button" class="wmbs-step-btn" (click)="stepFontSize(1)" aria-label="Aumentar tamaño">+</button>
          </div>

          <button type="button" class="wmbs-fmt-btn" [class.active]="fmt.bold" (click)="ed.onRibbonCommand({ command: 'bold' })" aria-label="Negrita"><strong>B</strong></button>
          <button type="button" class="wmbs-fmt-btn" [class.active]="fmt.italic" (click)="ed.onRibbonCommand({ command: 'italic' })" aria-label="Cursiva"><em>I</em></button>
          <button type="button" class="wmbs-fmt-btn" [class.active]="fmt.underline" (click)="ed.onRibbonCommand({ command: 'underline' })" aria-label="Subrayado"><u>U</u></button>
          <button type="button" class="wmbs-fmt-btn" [class.active]="fmt.strikeThrough" (click)="ed.onRibbonCommand({ command: 'strikeThrough' })" aria-label="Tachado"><s>S</s></button>
          <button type="button" class="wmbs-fmt-btn" [class.active]="fmt.subscript" (click)="ed.onRibbonCommand({ command: 'subscript' })" aria-label="Subíndice">x<sub>2</sub></button>
          <button type="button" class="wmbs-fmt-btn" [class.active]="fmt.superscript" (click)="ed.onRibbonCommand({ command: 'superscript' })" aria-label="Superíndice">x<sup>2</sup></button>

          <label class="wmbs-color-btn" title="Color de texto">
            <span class="wmbs-color-letter" [style.borderBottomColor]="textColor()">A</span>
            <input type="color" [value]="textColor()" (input)="onColorInput('foreColor', $event)" />
          </label>
          <label class="wmbs-color-btn" title="Resaltado">
            <span class="wmbs-color-letter" [style.borderBottomColor]="highlightColor()">H</span>
            <input type="color" [value]="highlightColor()" (input)="onColorInput('hiliteColor', $event)" />
          </label>
        </div>

        <!-- Fila 2: Alineación, listas, interlineado y sangría -->
        <div class="wmbs-row" (mousedown)="ed.rememberRibbonSelection()">
          <button type="button" class="wmbs-fmt-btn" [class.active]="fmt.justifyLeft" (click)="ed.onRibbonCommand({ command: 'justifyLeft' })" aria-label="Alinear izquierda">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="15" y2="12"/><line x1="3" y1="18" x2="18" y2="18"/></svg>
          </button>
          <button type="button" class="wmbs-fmt-btn" [class.active]="fmt.justifyCenter" (click)="ed.onRibbonCommand({ command: 'justifyCenter' })" aria-label="Centrar">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="3" y1="6" x2="21" y2="6"/><line x1="6" y1="12" x2="18" y2="12"/><line x1="4" y1="18" x2="20" y2="18"/></svg>
          </button>
          <button type="button" class="wmbs-fmt-btn" [class.active]="fmt.justifyRight" (click)="ed.onRibbonCommand({ command: 'justifyRight' })" aria-label="Alinear derecha">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="3" y1="6" x2="21" y2="6"/><line x1="9" y1="12" x2="21" y2="12"/><line x1="6" y1="18" x2="21" y2="18"/></svg>
          </button>
          <button type="button" class="wmbs-fmt-btn" [class.active]="fmt.justifyFull" (click)="ed.onRibbonCommand({ command: 'justifyFull' })" aria-label="Justificar">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="18" x2="21" y2="18"/></svg>
          </button>

          <span class="wmbs-sep"></span>

          <button type="button" class="wmbs-fmt-btn" [class.active]="fmt.insertUnorderedList" (click)="ed.onRibbonCommand({ command: 'insertUnorderedList' })" aria-label="Lista con viñetas">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><circle cx="4" cy="6" r="1"/><circle cx="4" cy="12" r="1"/><circle cx="4" cy="18" r="1"/></svg>
          </button>
          <button type="button" class="wmbs-fmt-btn" [class.active]="fmt.insertOrderedList" (click)="ed.onRibbonCommand({ command: 'insertOrderedList' })" aria-label="Lista numerada">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="10" y1="6" x2="21" y2="6"/><line x1="10" y1="12" x2="21" y2="12"/><line x1="10" y1="18" x2="21" y2="18"/><path d="M4 6h1v4"/><path d="M4 10h2"/><path d="M6 18H4c0-1 2-2 2-3s-1-1.5-2-1"/></svg>
          </button>
          <button type="button" class="wmbs-fmt-btn" (click)="cycleLineHeight()" title="Interlineado" aria-label="Interlineado">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 3v18"/><path d="m3 6 3-3 3 3"/><path d="m3 18 3 3 3-3"/><line x1="13" y1="6" x2="21" y2="6"/><line x1="13" y1="12" x2="21" y2="12"/><line x1="13" y1="18" x2="21" y2="18"/></svg>
          </button>
          <button type="button" class="wmbs-fmt-btn" (click)="ed.onRibbonCommand({ command: 'outdent' })" aria-label="Disminuir sangría">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="7 8 3 12 7 16"/><line x1="21" y1="12" x2="11" y2="12"/><line x1="21" y1="6" x2="11" y2="6"/><line x1="21" y1="18" x2="11" y2="18"/></svg>
          </button>
          <button type="button" class="wmbs-fmt-btn" (click)="ed.onRibbonCommand({ command: 'indent' })" aria-label="Aumentar sangría">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 8 7 12 3 16"/><line x1="21" y1="12" x2="11" y2="12"/><line x1="21" y1="6" x2="11" y2="6"/><line x1="21" y1="18" x2="11" y2="18"/></svg>
          </button>
        </div>

        <!-- Fila 3: Chips de estilos -->
        <div class="wmbs-row" (mousedown)="ed.rememberRibbonSelection()">
          @for (st of styleChips; track st.tag) {
            <button
              type="button"
              class="wmbs-chip"
              [class.active]="fmt.heading.toLowerCase() === st.match"
              (click)="ed.handleApplyHeading(st.tag)"
            >
              {{ st.label }}
            </button>
          }
        </div>
      } @else if (tab === 'insert') {
        <div class="wmbs-grid">
          <button type="button" class="wmbs-action-chip" [class.active]="tablePickerOpen()" (click)="openTablePicker()"><app-icon name="grid" [size]="14"></app-icon><span>{{ isEs ? 'Tabla' : 'Table' }}</span></button>
          <button type="button" class="wmbs-action-chip" (click)="ed.handleInsertImage()"><app-icon name="image" [size]="14"></app-icon><span>{{ isEs ? 'Imagen' : 'Image' }}</span></button>
          <button type="button" class="wmbs-action-chip" (click)="ed.handleInsertDrawingCanvas()"><app-icon name="canvas" [size]="14"></app-icon><span>{{ isEs ? 'Pizarra / Lienzo' : 'Drawing' }}</span></button>
          <button type="button" class="wmbs-action-chip" (click)="ed.handleInsertChartTable()"><app-icon name="sheet" [size]="14"></app-icon><span>{{ isEs ? 'Hoja Excel' : 'Spreadsheet' }}</span></button>
          <button type="button" class="wmbs-action-chip" (click)="ed.openLatexModal()"><app-icon name="sigma" [size]="14"></app-icon><span>LaTeX</span></button>
          <button type="button" class="wmbs-action-chip" (click)="ed.smartArtModalOpen.set(true)"><app-icon name="diagram" [size]="14"></app-icon><span>SmartArt</span></button>
          <button type="button" class="wmbs-action-chip" (click)="ed.iconsModalOpen.set(true)"><app-icon name="sparkles" [size]="14"></app-icon><span>{{ isEs ? 'Iconos' : 'Icons' }}</span></button>
          <button type="button" class="wmbs-action-chip" (click)="ed.handleInsertLink()"><app-icon name="link" [size]="14"></app-icon><span>{{ isEs ? 'Enlace' : 'Link' }}</span></button>
          <button type="button" class="wmbs-action-chip" (click)="ed.handleInsertPageBreak()"><app-icon name="file" [size]="14"></app-icon><span>{{ isEs ? 'Salto pág.' : 'Page break' }}</span></button>
          <button type="button" class="wmbs-action-chip" (click)="ed.handleInsertCodeBlock('typescript')"><app-icon name="code" [size]="14"></app-icon><span>{{ isEs ? 'Código' : 'Code' }}</span></button>
          <button type="button" class="wmbs-action-chip" (click)="ed.handleInsertChecklist()"><app-icon name="check" [size]="14"></app-icon><span>Checklist</span></button>
          <button type="button" class="wmbs-action-chip" (click)="ed.openNewCommentPanel()"><app-icon name="comment" [size]="14"></app-icon><span>{{ isEs ? 'Comentario' : 'Comment' }}</span></button>
        </div>
      } @else if (tab === 'file') {
        <div class="wmbs-grid">
          @if (!isReadOnly) {
            <button type="button" class="wmbs-action-chip" (click)="ed.openFilePicker()"><app-icon name="upload" [size]="14"></app-icon><span>{{ isEs ? 'Importar' : 'Import' }}</span></button>
          }
          <button type="button" class="wmbs-action-chip" (click)="ed.exportWord()"><app-icon name="download" [size]="14"></app-icon><span>DOCX</span></button>
          <button type="button" class="wmbs-action-chip" (click)="ed.exportPdf()"><app-icon name="file-text" [size]="14"></app-icon><span>PDF</span></button>
          <button type="button" class="wmbs-action-chip" (click)="ed.exportMarkdown()"><app-icon name="code" [size]="14"></app-icon><span>Markdown</span></button>
          <button type="button" class="wmbs-action-chip" (click)="ed.exportHtml()"><app-icon name="file" [size]="14"></app-icon><span>HTML</span></button>
          @if (!isReadOnly) {
            <button type="button" class="wmbs-action-chip" (click)="ed.handleAddNewPageAt(ed.activePageIndex())"><app-icon name="plus" [size]="14"></app-icon><span>{{ isEs ? 'Nueva pág.' : 'New page' }}</span></button>
          }
        </div>
      } @else if (tab === 'layout') {
        <div class="wmbs-row">
          @for (paper of paperOptions; track paper.id) {
            <button
              type="button"
              class="wmbs-chip"
              [class.active]="ed.layoutConfig().paperFormatId === paper.id"
              (click)="setPaperFormat(paper.id)"
            >{{ paper.label }}</button>
          }
        </div>
        <div class="wmbs-row">
          <button
            type="button"
            class="wmbs-chip"
            [class.active]="ed.layoutConfig().orientation === 'portrait'"
            (click)="setOrientation('portrait')"
          >{{ isEs ? 'Vertical' : 'Portrait' }}</button>
          <button
            type="button"
            class="wmbs-chip"
            [class.active]="ed.layoutConfig().orientation === 'landscape'"
            (click)="setOrientation('landscape')"
          >{{ isEs ? 'Horizontal' : 'Landscape' }}</button>
          <button type="button" class="wmbs-chip" (click)="ed.handleApplySectionColumns('1')">1 col</button>
          <button type="button" class="wmbs-chip" (click)="ed.handleApplySectionColumns('2')">2 cols</button>
        </div>
      } @else if (tab === 'styles') {
        <div class="wmbs-row">
          <button type="button" class="wmbs-action-chip" (click)="ed.openStyleDesigner()"><app-icon name="palette" [size]="14"></app-icon><span>{{ isEs ? 'Plantillas de estilo' : 'Style templates' }}</span></button>
          @for (tpl of ed.styleTemplates(); track tpl.id) {
            <button
              type="button"
              class="wmbs-chip"
              [class.active]="ed.activeTemplateId() === tpl.id"
              (click)="ed.handleApplyTemplateToDocument(tpl)"
            >{{ tpl.name }}</button>
          }
        </div>
      } @else if (tab === 'references') {
        <div class="wmbs-grid">
          <button type="button" class="wmbs-action-chip" (click)="ed.handleInsertToc()"><app-icon name="file-text" [size]="14"></app-icon><span>{{ isEs ? 'Insertar índice' : 'Insert TOC' }}</span></button>
          <button type="button" class="wmbs-action-chip" (click)="ed.handleUpdateToc()"><app-icon name="refresh" [size]="14"></app-icon><span>{{ isEs ? 'Actualizar índice' : 'Update TOC' }}</span></button>
          <button type="button" class="wmbs-action-chip" (click)="ed.handleOpenAcademic('sources')"><app-icon name="book" [size]="14"></app-icon><span>{{ isEs ? 'Fuentes APA' : 'APA Sources' }}</span></button>
          <button type="button" class="wmbs-action-chip" (click)="ed.handleInsertBibliography()"><app-icon name="file" [size]="14"></app-icon><span>{{ isEs ? 'Bibliografía' : 'Bibliography' }}</span></button>
        </div>
      } @else if (tab === 'review') {
        <div class="wmbs-grid">
          <button type="button" class="wmbs-action-chip" (click)="ed.openNewCommentPanel()"><app-icon name="comment" [size]="14"></app-icon><span>{{ isEs ? 'Nuevo comentario' : 'New comment' }}</span></button>
          <button type="button" class="wmbs-action-chip" [class.active]="ed.commentsPanelOpen()" (click)="ed.toggleCommentsPanel()"><app-icon name="panel" [size]="14"></app-icon><span>{{ isEs ? 'Ver comentarios' : 'Comments' }} ({{ ed.comments().length }})</span></button>
          <button type="button" class="wmbs-action-chip" [class.active]="ed.trackChangesEnabled()" (click)="ed.toggleTrackChanges()"><app-icon name="pen" [size]="14"></app-icon><span>{{ isEs ? 'Control cambios' : 'Track changes' }}</span></button>
        </div>
      } @else if (tab === 'view') {
        <div class="wmbs-grid">
          <button type="button" class="wmbs-action-chip" [class.active]="ed.showTocSidebar()" (click)="ed.showTocSidebar.set(!ed.showTocSidebar())"><app-icon name="panel" [size]="14"></app-icon><span>{{ isEs ? 'Índice' : 'Outline' }}</span></button>
          <button type="button" class="wmbs-action-chip" (click)="ed.viewMode.set(ed.viewMode() === 'read' ? 'print' : 'read')"><app-icon name="book" [size]="14"></app-icon><span>{{ ed.viewMode() === 'read' ? (isEs ? 'Editar' : 'Edit') : (isEs ? 'Lectura' : 'Read') }}</span></button>
          <button type="button" class="wmbs-action-chip" (click)="ed.resetMobileFitZoom()"><app-icon name="target" [size]="14"></app-icon><span>{{ isEs ? 'Ajustar ancho' : 'Fit width' }}</span></button>
          <button type="button" class="wmbs-action-chip" (click)="ed.setDocumentZoom(Math.max(40, ed.zoom() - 10))"><app-icon name="zoom-out" [size]="14"></app-icon><span>Zoom −</span></button>
          <button type="button" class="wmbs-action-chip" (click)="ed.setDocumentZoom(Math.min(180, ed.zoom() + 10))"><app-icon name="zoom-in" [size]="14"></app-icon><span>Zoom +</span></button>
          <button type="button" class="wmbs-action-chip" [class.active]="ed.darkCanvas()" (click)="ed.darkCanvas.set(!ed.darkCanvas())"><app-icon [name]="ed.darkCanvas() ? 'sun' : 'moon'" [size]="14"></app-icon><span>{{ isEs ? 'Hoja oscura' : 'Dark page' }}</span></button>
        </div>
      } @else if (tab === 'table') {
        <div class="wmbs-grid">
          <button type="button" class="wmbs-action-chip" (click)="ed.runContextTableAction('addRowAbove')"><span>{{ isEs ? '+ Fila arriba' : '+ Row above' }}</span></button>
          <button type="button" class="wmbs-action-chip" (click)="ed.runContextTableAction('addRowBelow')"><span>{{ isEs ? '+ Fila abajo' : '+ Row below' }}</span></button>
          <button type="button" class="wmbs-action-chip" (click)="ed.runContextTableAction('addColLeft')"><span>{{ isEs ? '+ Col izq.' : '+ Col left' }}</span></button>
          <button type="button" class="wmbs-action-chip" (click)="ed.runContextTableAction('addColRight')"><span>{{ isEs ? '+ Col der.' : '+ Col right' }}</span></button>
          <button type="button" class="wmbs-action-chip" (click)="ed.runContextTableAction('delRow')"><span>{{ isEs ? 'Quitar fila' : 'Delete row' }}</span></button>
          <button type="button" class="wmbs-action-chip" (click)="ed.runContextTableAction('delCol')"><span>{{ isEs ? 'Quitar col.' : 'Delete col' }}</span></button>
        </div>
      } @else if (tab === 'image') {
        <div class="wmbs-grid">
          <button type="button" class="wmbs-action-chip" (click)="ed.handleInsertImage()"><app-icon name="image" [size]="14"></app-icon><span>{{ isEs ? 'Nueva imagen' : 'New image' }}</span></button>
          <button type="button" class="wmbs-action-chip" (click)="ed.clearObjectSelection()"><app-icon name="close" [size]="14"></app-icon><span>{{ isEs ? 'Deseleccionar' : 'Deselect' }}</span></button>
        </div>
      }
    </app-mobile-bottom-sheet>

    @if (tablePickerOpen()) {
      <div class="wmbs-table-backdrop" (click)="tablePickerOpen.set(false)">
        <div class="wmbs-table-dialog" role="dialog" aria-modal="true" [attr.aria-label]="isEs ? 'Insertar tabla' : 'Insert table'" (click)="$event.stopPropagation()">
          <div class="wmbs-table-header">
            <strong>{{ isEs ? 'Insertar tabla' : 'Insert table' }}</strong>
            <button type="button" class="wmbs-table-close" (click)="tablePickerOpen.set(false)" aria-label="Cerrar">
              <app-icon name="close" [size]="15"></app-icon>
            </button>
          </div>

          <div class="wmbs-table-fields">
            <div class="wmbs-table-field">
              <span>{{ isEs ? 'Filas' : 'Rows' }}</span>
              <div class="wmbs-stepper">
                <button type="button" class="wmbs-step-btn" (click)="stepTableRows(-1)" aria-label="Menos filas">−</button>
                <span class="wmbs-step-val">{{ tableRows() }}</span>
                <button type="button" class="wmbs-step-btn" (click)="stepTableRows(1)" aria-label="Más filas">+</button>
              </div>
            </div>
            <div class="wmbs-table-field">
              <span>{{ isEs ? 'Columnas' : 'Columns' }}</span>
              <div class="wmbs-stepper">
                <button type="button" class="wmbs-step-btn" (click)="stepTableCols(-1)" aria-label="Menos columnas">−</button>
                <span class="wmbs-step-val">{{ tableCols() }}</span>
                <button type="button" class="wmbs-step-btn" (click)="stepTableCols(1)" aria-label="Más columnas">+</button>
              </div>
            </div>
          </div>

          <div class="wmbs-table-presets">
            @for (preset of tablePresets; track preset.label) {
              <button
                type="button"
                class="wmbs-chip"
                [class.active]="tableRows() === preset.rows && tableCols() === preset.cols"
                (click)="tableRows.set(preset.rows); tableCols.set(preset.cols)"
              >{{ preset.label }}</button>
            }
          </div>

          <div class="wmbs-table-actions">
            <button type="button" class="wmbs-chip" (click)="tablePickerOpen.set(false)">
              {{ isEs ? 'Cancelar' : 'Cancel' }}
            </button>
            <button type="button" class="wmbs-primary-btn" (click)="confirmInsertTable()">
              {{ isEs ? 'Insertar' : 'Insert' }} ({{ tableRows() }}×{{ tableCols() }})
            </button>
          </div>
        </div>
      </div>
    }
  `,
  styles: `
    :host {
      display: block;
      width: 100%;
      flex-shrink: 0;
    }
    .wmbs-row {
      display: flex;
      align-items: center;
      gap: 6px;
      overflow-x: auto;
      padding: 2px 0;
      scrollbar-width: none;
    }
    .wmbs-row::-webkit-scrollbar {
      display: none;
    }
    .wmbs-grid {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      padding: 2px 0 4px;
    }
    :host(.wmbs-keyboard-mode) .wmbs-row,
    :host(.wmbs-keyboard-mode) .wmbs-grid {
      display: contents;
    }
    .wmbs-select {
      height: 34px;
      max-width: 138px;
      padding: 0 8px;
      border-radius: 8px;
      border: 1px solid var(--border);
      background: var(--bg);
      color: var(--text);
      font-size: 12px;
      font-weight: 500;
      flex-shrink: 0;
    }
    .wmbs-stepper {
      display: inline-flex;
      align-items: center;
      height: 34px;
      border: 1px solid var(--border);
      border-radius: 8px;
      background: var(--bg);
      flex-shrink: 0;
    }
    .wmbs-step-btn {
      width: 28px;
      height: 100%;
      display: grid;
      place-items: center;
      color: var(--muted);
      font-size: 14px;
    }
    .wmbs-step-val {
      padding: 0 6px;
      font-size: 12px;
      font-weight: 600;
      font-variant-numeric: tabular-nums;
      color: var(--text);
      white-space: nowrap;
    }
    .wmbs-fmt-btn {
      min-width: 34px;
      height: 34px;
      padding: 0 7px;
      border-radius: 8px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      color: var(--text);
      font-size: 13px;
      flex-shrink: 0;
      transition: background-color 120ms ease, color 120ms ease;
    }
    .wmbs-fmt-btn:hover {
      background: var(--soft);
    }
    .wmbs-fmt-btn.active {
      background: var(--accent-soft);
      color: var(--accent);
    }
    .wmbs-color-btn {
      position: relative;
      width: 34px;
      height: 34px;
      border-radius: 8px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      flex-shrink: 0;
    }
    .wmbs-color-btn input {
      position: absolute;
      inset: 0;
      opacity: 0;
      cursor: pointer;
    }
    .wmbs-color-letter {
      font-size: 13px;
      font-weight: 700;
      line-height: 1;
      padding: 0 2px 2px;
      border-bottom: 3px solid currentColor;
    }
    .wmbs-sep {
      width: 1px;
      height: 20px;
      background: var(--border);
      flex-shrink: 0;
      margin: 0 2px;
    }
    .wmbs-chip,
    .wmbs-action-chip {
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
    .wmbs-chip:hover,
    .wmbs-action-chip:hover {
      background: var(--soft);
    }
    .wmbs-chip.active,
    .wmbs-action-chip.active {
      background: var(--accent-soft);
      border-color: var(--accent);
      color: var(--accent);
      font-weight: 600;
    }
    .wmbs-tab-menu {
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
    .wmbs-tab-menu-item {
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
    .wmbs-tab-menu-item:hover {
      background: var(--soft);
    }
    .wmbs-tab-menu-item.active {
      background: var(--accent-soft);
      color: var(--accent);
      font-weight: 600;
    }
    .wmbs-table-backdrop {
      position: fixed;
      inset: 0;
      z-index: 1100;
      display: flex;
      align-items: flex-end;
      justify-content: center;
      background: rgb(15 23 42 / 42%);
      backdrop-filter: blur(2px);
    }
    .wmbs-table-dialog {
      width: 100vw;
      background: var(--bg);
      color: var(--text);
      border-top: 1px solid var(--border);
      border-radius: 16px 16px 0 0;
      padding: 16px 16px calc(16px + env(safe-area-inset-bottom, 0px));
      display: flex;
      flex-direction: column;
      gap: 14px;
      box-shadow: 0 -10px 30px rgb(0 0 0 / 16%);
    }
    .wmbs-table-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      font-size: 15px;
    }
    .wmbs-table-close {
      width: 32px;
      height: 32px;
      display: grid;
      place-items: center;
      border-radius: 8px;
      color: var(--muted);
    }
    .wmbs-table-fields {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 12px;
    }
    .wmbs-table-field {
      display: flex;
      flex-direction: column;
      gap: 6px;
      font-size: 12px;
      font-weight: 600;
      color: var(--muted);
    }
    .wmbs-table-field .wmbs-stepper {
      justify-content: space-between;
      width: 100%;
      height: 40px;
    }
    .wmbs-table-field .wmbs-step-btn {
      width: 38px;
      font-size: 16px;
    }
    .wmbs-table-presets {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
    }
    .wmbs-table-actions {
      display: flex;
      align-items: center;
      justify-content: flex-end;
      gap: 8px;
    }
    .wmbs-primary-btn {
      height: 38px;
      padding: 0 16px;
      border-radius: 8px;
      background: var(--accent);
      color: #ffffff;
      font-size: 13px;
      font-weight: 600;
    }
  `,
})
export class WordMobileBottomSheetComponent {
  readonly editor = input.required<PureDocEditorComponent>();
  readonly aiService = inject(AiService);
  readonly i18n = inject(I18nService);
  readonly viewport = inject(ViewportService);
  readonly Math = Math;

  readonly sheetState = signal<MobileSheetState>('half');
  readonly tabPickerOpen = signal<boolean>(false);
  readonly tablePickerOpen = signal<boolean>(false);
  readonly tableRows = signal<number>(3);
  readonly tableCols = signal<number>(3);
  readonly tablePresets = [
    { rows: 2, cols: 2, label: '2×2' },
    { rows: 3, cols: 3, label: '3×3' },
    { rows: 4, cols: 3, label: '4×3' },
    { rows: 5, cols: 4, label: '5×4' },
  ];
  readonly textColor = signal<string>('#161917');
  readonly highlightColor = signal<string>('#fef08a');
  readonly fonts = FONT_FAMILIES;
  readonly allTabs: RibbonTab[] = [
    'file',
    'home',
    'insert',
    'table',
    'image',
    'styles',
    'layout',
    'references',
    'review',
    'view',
  ];

  readonly styleChips = [
    { tag: 'p', match: 'p', label: 'Normal' },
    { tag: 'h1', match: 'h1', label: 'Heading 1' },
    { tag: 'h2', match: 'h2', label: 'Heading 2' },
    { tag: 'h3', match: 'h3', label: 'Heading 3' },
    { tag: 'h4', match: 'h4', label: 'Title' },
  ];

  readonly paperOptions: { id: PaperFormatId; label: string }[] = [
    { id: 'letter', label: PAPER_FORMAT_PRESETS.letter.name },
    { id: 'a4', label: PAPER_FORMAT_PRESETS.a4.name },
    { id: 'legal', label: PAPER_FORMAT_PRESETS.legal.name },
    { id: 'oficio', label: PAPER_FORMAT_PRESETS.oficio.name },
  ];

  private readonly lineHeights = ['1.15', '1.5', '2'];
  private lineHeightIndex = 0;

  tabLabel(tab: RibbonTab): string {
    const entry = TAB_LABELS[tab] ?? TAB_LABELS.home;
    return this.i18n.currentLang() === 'es' ? entry.es : entry.en;
  }

  activeFontLabel(raw: string | undefined): string {
    const cleaned = (raw || '').replace(/['"]/g, '').split(',')[0].trim();
    return cleaned || 'Times New Roman';
  }

  activeFontValue(raw: string | undefined): string {
    const label = this.activeFontLabel(raw).toLowerCase();
    const match = this.fonts.find(
      (f) => f.value === raw || f.label.toLowerCase() === label || f.value.toLowerCase().includes(label),
    );
    return match ? match.value : (raw || this.fonts[1].value);
  }

  hasFontOption(raw: string | undefined): boolean {
    const label = this.activeFontLabel(raw).toLowerCase();
    return this.fonts.some(
      (f) => f.value === raw || f.label.toLowerCase() === label || f.value.toLowerCase().includes(label),
    );
  }

  visibleTabs(hasActiveTable: boolean, isReadOnly = false): RibbonTab[] {
    if (isReadOnly) return ['file', 'view'];
    return hasActiveTable ? this.allTabs : this.allTabs.filter((t) => t !== 'table');
  }

  toggleTabPicker(): void {
    this.tabPickerOpen.update((v) => !v);
  }

  openTablePicker(): void {
    this.editor().rememberRibbonSelection();
    this.tablePickerOpen.set(true);
  }

  stepTableRows(delta: number): void {
    this.tableRows.update((v) => Math.max(1, Math.min(20, v + delta)));
  }

  stepTableCols(delta: number): void {
    this.tableCols.update((v) => Math.max(1, Math.min(12, v + delta)));
  }

  confirmInsertTable(): void {
    this.editor().handleInsertTable(this.tableRows(), this.tableCols());
    this.tablePickerOpen.set(false);
  }

  selectTabFromMenu(tab: RibbonTab): void {
    this.editor().activeTab.set(tab);
    this.tabPickerOpen.set(false);
    if (this.sheetState() === 'collapsed') {
      this.sheetState.set('half');
    }
  }

  stepFontSize(delta: number): void {
    const ed = this.editor();
    const current = Number(ed.formats().fontSize) || 11;
    const next = Math.max(8, Math.min(72, current + delta));
    ed.handleApplyFontSizePt(String(next), '3');
  }

  onColorInput(command: 'foreColor' | 'hiliteColor', event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    if (command === 'foreColor') this.textColor.set(value);
    else this.highlightColor.set(value);
    this.editor().onRibbonCommand({ command, value });
  }

  cycleLineHeight(): void {
    this.lineHeightIndex = (this.lineHeightIndex + 1) % this.lineHeights.length;
    this.editor().handleApplyLineHeight(this.lineHeights[this.lineHeightIndex]);
  }

  setPaperFormat(paperFormatId: PaperFormatId): void {
    this.editor().handleUpdateLayout((prev) => ({ ...prev, paperFormatId }));
  }

  setOrientation(orientation: 'portrait' | 'landscape'): void {
    this.editor().handleUpdateLayout((prev) => ({ ...prev, orientation }));
  }

  onSheetMouseDown(event: MouseEvent): void {
    const target = event.target as HTMLElement | null;
    if (target && (target.tagName === 'SELECT' || target.tagName === 'INPUT' || target.closest('select, input'))) {
      return;
    }
    event.preventDefault();
  }
}
