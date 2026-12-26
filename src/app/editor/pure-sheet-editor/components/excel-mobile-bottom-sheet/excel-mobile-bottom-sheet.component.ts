import { ChangeDetectionStrategy, Component, inject, input, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import type { PureSheetEditorComponent } from '../../pure-sheet-editor.component';
import { FONT_FAMILIES } from '../../../../shared/constants/fonts.constants';
import { MobileBottomSheetComponent, MobileSheetState } from '../../../../shared/components/mobile';
import { IconComponent } from '../../../../shared/components/icon/icon.component';
import { AiService } from '../../../../core/services/ai.service';
import { I18nService } from '../../../../core/services/i18n.service';
import { ViewportService } from '../../../../core/services/viewport.service';
import type { NumberFormat } from '../../models/excel.model';

const EXCEL_TAB_LABELS: Record<string, { es: string; en: string }> = {
  File: { es: 'Archivo', en: 'File' },
  Home: { es: 'Inicio', en: 'Home' },
  Insert: { es: 'Insertar', en: 'Insert' },
  Draw: { es: 'Dibujar', en: 'Draw' },
  'Page Layout': { es: 'Disposición', en: 'Page Layout' },
  Formulas: { es: 'Fórmulas', en: 'Formulas' },
  Data: { es: 'Datos', en: 'Data' },
  View: { es: 'Vista', en: 'View' },
  'Chart Design': { es: 'Diseño de Gráfico', en: 'Chart Design' },
};

/**
 * Bottom sheet móvil dedicado para el editor de hojas de cálculo (Excel).
 * Comparte el mismo diseño editorial compacto de Word: selector de sección con menú,
 * chip IA, búsqueda, filas de formato y barra de una sola fila al abrir el teclado.
 */
@Component({
  selector: 'app-excel-mobile-bottom-sheet',
  standalone: true,
  host: {
    '[class.embs-keyboard-mode]': 'viewport.keyboardOpen()',
  },
  imports: [CommonModule, FormsModule, MobileBottomSheetComponent, IconComponent],
  template: `
    @let ed = editor();
    @let style = ed.activeCellStyle;
    @let hasChart = !!ed.selectedChart;
    @let currentTab = activeTab() || ed.activeRibbonTab;
    @let tab = currentTab === 'Chart Design' && !hasChart ? 'Home' : currentTab;
    @let isEs = i18n.currentLang() === 'es';

    <app-mobile-bottom-sheet
      [title]="tabLabel(tab)"
      [state]="sheetState()"
      [showTitleChevron]="true"
      [titleMenuOpen]="tabPickerOpen()"
      (stateChange)="sheetState.set($event)"
      (titleClick)="toggleTabPicker()"
      (aiClick)="aiService.toggleSidebar()"
      (searchClick)="ed.openFindReplaceModal(false)"
      (mousedown)="onSheetMouseDown($event)"
      [showAiButton]="true"
      [showSearchButton]="true"
      ariaLabel="Herramientas de hoja de cálculo"
    >
      @if (tabPickerOpen()) {
        <div sheetTitleMenu class="embs-tab-menu" role="menu">
          @for (item of visibleTabs(hasChart); track item) {
            <button
              type="button"
              role="menuitem"
              class="embs-tab-menu-item"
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

      @if (tab === 'Home') {
        <!-- Fila 1: Fuente, tamaño stepper y formato de carácter -->
        <div class="embs-row">
          <select
            class="embs-select"
            [ngModel]="activeFontValue(style?.fontFamily)"
            (ngModelChange)="ed.applyStyleChange({ fontFamily: $event })"
            aria-label="Fuente"
          >
            @if (!hasFontOption(style?.fontFamily)) {
              <option [value]="style?.fontFamily || ''">{{ activeFontLabel(style?.fontFamily) }}</option>
            }
            @for (font of fonts; track font.value) {
              <option [value]="font.value">{{ font.label }}</option>
            }
          </select>

          <div class="embs-stepper">
            <button type="button" class="embs-step-btn" (click)="stepFontSize(-1)" aria-label="Reducir tamaño">−</button>
            <span class="embs-step-val">{{ style?.fontSize || 11 }} pt</span>
            <button type="button" class="embs-step-btn" (click)="stepFontSize(1)" aria-label="Aumentar tamaño">+</button>
          </div>

          <button type="button" class="embs-fmt-btn" [class.active]="!!style?.bold" (click)="ed.applyStyleChange({ bold: !style?.bold })" aria-label="Negrita"><strong>B</strong></button>
          <button type="button" class="embs-fmt-btn" [class.active]="!!style?.italic" (click)="ed.applyStyleChange({ italic: !style?.italic })" aria-label="Cursiva"><em>I</em></button>
          <button type="button" class="embs-fmt-btn" [class.active]="!!style?.underline" (click)="ed.applyStyleChange({ underline: !style?.underline })" aria-label="Subrayado"><u>U</u></button>

          <label class="embs-color-btn" title="Color de texto">
            <span class="embs-color-letter" [style.borderBottomColor]="style?.textColor || textColor()">A</span>
            <input type="color" [value]="style?.textColor || textColor()" (input)="onColorInput('textColor', $event)" />
          </label>
          <label class="embs-color-btn" title="Color de relleno">
            <span class="embs-color-letter" [style.borderBottomColor]="style?.bgColor || fillColor()">R</span>
            <input type="color" [value]="style?.bgColor || fillColor()" (input)="onColorInput('bgColor', $event)" />
          </label>
        </div>

        <!-- Fila 2: Alineación, ajuste, combinar, bordes y formato numérico -->
        <div class="embs-row">
          <button type="button" class="embs-fmt-btn" [class.active]="style?.align === 'left'" (click)="ed.applyStyleChange({ align: 'left' })" aria-label="Alinear izquierda">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="15" y2="12"/><line x1="3" y1="18" x2="18" y2="18"/></svg>
          </button>
          <button type="button" class="embs-fmt-btn" [class.active]="style?.align === 'center'" (click)="ed.applyStyleChange({ align: 'center' })" aria-label="Centrar">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="3" y1="6" x2="21" y2="6"/><line x1="6" y1="12" x2="18" y2="12"/><line x1="4" y1="18" x2="20" y2="18"/></svg>
          </button>
          <button type="button" class="embs-fmt-btn" [class.active]="style?.align === 'right'" (click)="ed.applyStyleChange({ align: 'right' })" aria-label="Alinear derecha">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="3" y1="6" x2="21" y2="6"/><line x1="9" y1="12" x2="21" y2="12"/><line x1="6" y1="18" x2="21" y2="18"/></svg>
          </button>

          <span class="embs-sep"></span>

          <button type="button" class="embs-chip" [class.active]="!!style?.wrapText" (click)="ed.applyStyleChange({ wrapText: !style?.wrapText })">
            {{ isEs ? 'Ajustar' : 'Wrap' }}
          </button>
          <button type="button" class="embs-chip" [class.active]="ed.selectionIsMerged" (click)="ed.toggleMerge()">
            {{ isEs ? 'Combinar' : 'Merge' }}
          </button>
          <button type="button" class="embs-chip" (click)="ed.applyBorderPreset({ preset: 'all', lineStyle: 'thin', color: '#475569' })">
            {{ isEs ? 'Bordes' : 'Borders' }}
          </button>

          <span class="embs-sep"></span>

          @for (nf of numberFormats; track nf.id) {
            <button
              type="button"
              class="embs-chip"
              [class.active]="(style?.numberFormat || 'general') === nf.id"
              (click)="ed.applyStyleChange({ numberFormat: nf.id })"
            >{{ nf.label }}</button>
          }
        </div>

        <!-- Fila 3: Acciones rápidas de celdas -->
        <div class="embs-row">
          <button type="button" class="embs-chip" (click)="ed.handleInsertRowAbove()">+ {{ isEs ? 'Fila' : 'Row' }}</button>
          <button type="button" class="embs-chip" (click)="ed.handleInsertColLeft()">+ {{ isEs ? 'Columna' : 'Column' }}</button>
          <button type="button" class="embs-chip" (click)="ed.handleAutoSum('SUM')">Σ {{ isEs ? 'Suma' : 'Sum' }}</button>
          <button type="button" class="embs-chip" (click)="ed.conditionalModalOpen = true">{{ isEs ? 'Condicional' : 'Conditional' }}</button>
          <button type="button" class="embs-chip" (click)="ed.handleClearContent()">{{ isEs ? 'Limpiar' : 'Clear' }}</button>
        </div>
      } @else if (tab === 'Insert') {
        <div class="embs-grid">
          <button type="button" class="embs-action-chip" (click)="ed.handleOpenChartModal({ tab: 'all', category: 'column' })"><app-icon name="sheet" [size]="14"></app-icon><span>{{ isEs ? 'Gráfico' : 'Chart' }}</span></button>
          <button type="button" class="embs-action-chip" (click)="ed.handleInsertChartSheet()"><app-icon name="presentation" [size]="14"></app-icon><span>{{ isEs ? 'Hoja gráfico' : 'Chart sheet' }}</span></button>
          <button type="button" class="embs-action-chip" (click)="ed.openPictureInsert()"><app-icon name="image" [size]="14"></app-icon><span>{{ isEs ? 'Imagen' : 'Image' }}</span></button>
          <button type="button" class="embs-action-chip" (click)="ed.pivotModalOpen = true"><app-icon name="grid" [size]="14"></app-icon><span>{{ isEs ? 'Tabla dinámica' : 'Pivot table' }}</span></button>
          <button type="button" class="embs-action-chip" (click)="ed.openSparklineModal()"><app-icon name="diagram" [size]="14"></app-icon><span>{{ isEs ? 'Minigráfico' : 'Sparkline' }}</span></button>
          <button type="button" class="embs-action-chip" (click)="ed.openHyperlinkEditor(ed.selectedCell.col, ed.selectedCell.row)"><app-icon name="link" [size]="14"></app-icon><span>{{ isEs ? 'Enlace' : 'Link' }}</span></button>
          <button type="button" class="embs-action-chip" (click)="ed.handleInsertCheckbox()"><app-icon name="check" [size]="14"></app-icon><span>{{ isEs ? 'Casilla' : 'Checkbox' }}</span></button>
          <button type="button" class="embs-action-chip" (click)="ed.shapesPickerOpen = true"><app-icon name="canvas" [size]="14"></app-icon><span>{{ isEs ? 'Formas' : 'Shapes' }}</span></button>
          <button type="button" class="embs-action-chip" (click)="ed.iconsPickerOpen = true"><app-icon name="sparkles" [size]="14"></app-icon><span>{{ isEs ? 'Iconos' : 'Icons' }}</span></button>
        </div>
      } @else if (tab === 'Formulas') {
        <div class="embs-grid">
          <button type="button" class="embs-action-chip" (click)="ed.functionsDrawerOpen = true"><app-icon name="sigma" [size]="14"></app-icon><span>{{ isEs ? 'Funciones (fx)' : 'Functions (fx)' }}</span></button>
          <button type="button" class="embs-chip" (click)="ed.handleAutoSum('SUM')">SUM</button>
          <button type="button" class="embs-chip" (click)="ed.handleAutoSum('AVERAGE')">AVERAGE</button>
          <button type="button" class="embs-chip" (click)="ed.handleAutoSum('COUNT')">COUNT</button>
          <button type="button" class="embs-chip" (click)="ed.handleAutoSum('MAX')">MAX</button>
          <button type="button" class="embs-chip" (click)="ed.handleAutoSum('MIN')">MIN</button>
          <button type="button" class="embs-action-chip" [class.active]="ed.showFormulasInCells" (click)="ed.toggleShowFormulas()"><span>{{ isEs ? 'Mostrar fórmulas' : 'Show formulas' }}</span></button>
          <button type="button" class="embs-action-chip" (click)="ed.recalculateSheet()"><app-icon name="refresh" [size]="14"></app-icon><span>{{ isEs ? 'Recalcular' : 'Recalculate' }}</span></button>
          <button type="button" class="embs-action-chip" (click)="ed.openNames()"><app-icon name="tag" [size]="14"></app-icon><span>{{ isEs ? 'Nombres' : 'Names' }}</span></button>
        </div>
      } @else if (tab === 'Data') {
        <div class="embs-grid">
          <button type="button" class="embs-action-chip" (click)="ed.handleApplySort('asc')"><span>A → Z</span></button>
          <button type="button" class="embs-action-chip" (click)="ed.handleApplySort('desc')"><span>Z → A</span></button>
          <button type="button" class="embs-action-chip" [class.active]="ed.filtersEnabled" (click)="ed.handleToggleFilter()"><span>{{ isEs ? 'Filtro' : 'Filter' }}</span></button>
          @if (ed.hasActiveColumnFilters) {
            <button type="button" class="embs-action-chip" (click)="ed.clearAllColumnFilters()"><span>{{ isEs ? 'Limpiar filtros' : 'Clear filters' }}</span></button>
          }
          <button type="button" class="embs-action-chip" (click)="ed.dataValidationModalOpen = true"><span>{{ isEs ? 'Validación' : 'Validation' }}</span></button>
          <button type="button" class="embs-action-chip" (click)="ed.removeDuplicatesModalOpen = true"><span>{{ isEs ? 'Duplicados' : 'Duplicates' }}</span></button>
          <button type="button" class="embs-action-chip" (click)="ed.textToColumnsModalOpen = true"><span>{{ isEs ? 'Texto a cols.' : 'Text to cols' }}</span></button>
        </div>
      } @else if (tab === 'File') {
        <div class="embs-grid">
          <button type="button" class="embs-action-chip" (click)="ed.saveCurrentDocument()"><app-icon name="save" [size]="14"></app-icon><span>{{ isEs ? 'Guardar' : 'Save' }}</span></button>
          <button type="button" class="embs-action-chip" (click)="ed.openXlsxImport()"><app-icon name="upload" [size]="14"></app-icon><span>{{ isEs ? 'Importar .xlsx' : 'Import .xlsx' }}</span></button>
          <button type="button" class="embs-action-chip" (click)="ed.exportXlsxFile()"><app-icon name="download" [size]="14"></app-icon><span>.xlsx</span></button>
          <button type="button" class="embs-action-chip" (click)="ed.exportCsv()"><app-icon name="file-text" [size]="14"></app-icon><span>CSV</span></button>
          <button type="button" class="embs-action-chip" (click)="ed.loadSampleBusinessData()"><app-icon name="sparkles" [size]="14"></app-icon><span>{{ isEs ? 'Datos demo' : 'Demo data' }}</span></button>
        </div>
      } @else if (tab === 'Page Layout') {
        <div class="embs-grid">
          <button type="button" class="embs-chip" [class.active]="(ed.activeSheet.pageLayout?.orientation || 'portrait') === 'portrait'" (click)="ed.handleUpdatePageLayout({ orientation: 'portrait' })">{{ isEs ? 'Vertical' : 'Portrait' }}</button>
          <button type="button" class="embs-chip" [class.active]="ed.activeSheet.pageLayout?.orientation === 'landscape'" (click)="ed.handleUpdatePageLayout({ orientation: 'landscape' })">{{ isEs ? 'Horizontal' : 'Landscape' }}</button>
          <button type="button" class="embs-action-chip" (click)="ed.handleSetPrintAreaFromSelection()"><span>{{ isEs ? 'Área impresión' : 'Print area' }}</span></button>
          <button type="button" class="embs-action-chip" (click)="ed.handleClearPrintArea()"><span>{{ isEs ? 'Quitar área' : 'Clear area' }}</span></button>
        </div>
      } @else if (tab === 'Draw') {
        <div class="embs-grid">
          <button type="button" class="embs-chip" [class.active]="ed.activeDrawTool === 'select'" (click)="ed.setDrawTool('select')">{{ isEs ? 'Seleccionar' : 'Select' }}</button>
          <button type="button" class="embs-chip" [class.active]="ed.activeDrawTool === 'pen'" (click)="ed.setDrawTool('pen')">{{ isEs ? 'Lápiz' : 'Pen' }}</button>
          <button type="button" class="embs-chip" [class.active]="ed.activeDrawTool === 'highlighter'" (click)="ed.setDrawTool('highlighter')">{{ isEs ? 'Resaltador' : 'Highlighter' }}</button>
          <button type="button" class="embs-chip" [class.active]="ed.activeDrawTool === 'eraser'" (click)="ed.setDrawTool('eraser')">{{ isEs ? 'Borrador' : 'Eraser' }}</button>
          <button type="button" class="embs-action-chip" (click)="ed.handleClearDrawings()"><app-icon name="trash" [size]="14"></app-icon><span>{{ isEs ? 'Limpiar' : 'Clear' }}</span></button>
        </div>
      } @else if (tab === 'View') {
        <div class="embs-grid">
          <button type="button" class="embs-chip" [class.active]="ed.showGridlines" (click)="ed.toggleGridlines()">{{ isEs ? 'Cuadrícula' : 'Gridlines' }}</button>
          <button type="button" class="embs-chip" [class.active]="ed.showHeadings" (click)="ed.toggleHeadings()">{{ isEs ? 'Encabezados' : 'Headings' }}</button>
          <button type="button" class="embs-chip" [class.active]="ed.showFormulaBar" (click)="ed.showFormulaBar = !ed.showFormulaBar">{{ isEs ? 'Barra fórmulas' : 'Formula bar' }}</button>
          <button type="button" class="embs-action-chip" (click)="ed.handleSetFreezePanes({ rows: 1, cols: 0 })"><span>{{ isEs ? 'Inmovilizar fila 1' : 'Freeze top row' }}</span></button>
          <button type="button" class="embs-action-chip" (click)="ed.handleUnfreezePanes()"><span>{{ isEs ? 'Desinmovilizar' : 'Unfreeze' }}</span></button>
          <button type="button" class="embs-action-chip" (click)="ed.zoomOut()"><app-icon name="zoom-out" [size]="14"></app-icon><span>Zoom −</span></button>
          <button type="button" class="embs-action-chip" (click)="ed.zoomIn()"><app-icon name="zoom-in" [size]="14"></app-icon><span>Zoom +</span></button>
          <button type="button" class="embs-action-chip" [class.active]="ed.darkCanvas" (click)="ed.setDarkCanvas(!ed.darkCanvas)"><app-icon [name]="ed.darkCanvas ? 'sun' : 'moon'" [size]="14"></app-icon><span>{{ isEs ? 'Hoja oscura' : 'Dark grid' }}</span></button>
        </div>
      } @else if (tab === 'Chart Design') {
        <div class="embs-grid">
          <button type="button" class="embs-action-chip" (click)="ed.openSelectedChartType()"><span>{{ isEs ? 'Tipo gráfico' : 'Chart type' }}</span></button>
          <button type="button" class="embs-action-chip" (click)="ed.configureChartData()"><span>{{ isEs ? 'Datos' : 'Data' }}</span></button>
          <button type="button" class="embs-action-chip" (click)="ed.configureChartData(ed.selectedChart, 'appearance')"><span>{{ isEs ? 'Apariencia' : 'Appearance' }}</span></button>
          <button type="button" class="embs-action-chip" (click)="ed.deleteSelectedChart()"><app-icon name="trash" [size]="14"></app-icon><span>{{ isEs ? 'Eliminar' : 'Delete' }}</span></button>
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
    .embs-row {
      display: flex;
      align-items: center;
      gap: 6px;
      overflow-x: auto;
      padding: 2px 0;
      scrollbar-width: none;
    }
    .embs-row::-webkit-scrollbar {
      display: none;
    }
    .embs-grid {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      padding: 2px 0 4px;
    }
    :host(.embs-keyboard-mode) .embs-row,
    :host(.embs-keyboard-mode) .embs-grid {
      display: contents;
    }
    .embs-select {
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
    .embs-stepper {
      display: inline-flex;
      align-items: center;
      height: 34px;
      border: 1px solid var(--border);
      border-radius: 8px;
      background: var(--bg);
      flex-shrink: 0;
    }
    .embs-step-btn {
      width: 28px;
      height: 100%;
      display: grid;
      place-items: center;
      color: var(--muted);
      font-size: 14px;
    }
    .embs-step-val {
      padding: 0 6px;
      font-size: 12px;
      font-weight: 600;
      font-variant-numeric: tabular-nums;
      color: var(--text);
      white-space: nowrap;
    }
    .embs-fmt-btn {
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
    .embs-fmt-btn:hover {
      background: var(--soft);
    }
    .embs-fmt-btn.active {
      background: var(--accent-soft);
      color: var(--accent);
    }
    .embs-color-btn {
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
    .embs-color-btn input {
      position: absolute;
      inset: 0;
      opacity: 0;
      cursor: pointer;
    }
    .embs-color-letter {
      font-size: 13px;
      font-weight: 700;
      line-height: 1;
      padding: 0 2px 2px;
      border-bottom: 3px solid currentColor;
    }
    .embs-sep {
      width: 1px;
      height: 20px;
      background: var(--border);
      flex-shrink: 0;
      margin: 0 2px;
    }
    .embs-chip,
    .embs-action-chip {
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
    .embs-chip:hover,
    .embs-action-chip:hover {
      background: var(--soft);
    }
    .embs-chip.active,
    .embs-action-chip.active {
      background: var(--accent-soft);
      border-color: var(--accent);
      color: var(--accent);
      font-weight: 600;
    }
    .embs-tab-menu {
      position: absolute;
      left: 0;
      bottom: calc(100% + 8px);
      z-index: 65;
      min-width: 184px;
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
    .embs-tab-menu-item {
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
    .embs-tab-menu-item:hover {
      background: var(--soft);
    }
    .embs-tab-menu-item.active {
      background: var(--accent-soft);
      color: var(--accent);
      font-weight: 600;
    }
  `,
})
export class ExcelMobileBottomSheetComponent {
  readonly editor = input.required<PureSheetEditorComponent>();
  readonly activeTab = input<string>('Home');
  readonly aiService = inject(AiService);
  readonly i18n = inject(I18nService);
  readonly viewport = inject(ViewportService);

  readonly sheetState = signal<MobileSheetState>('half');
  readonly tabPickerOpen = signal<boolean>(false);
  readonly textColor = signal<string>('#161917');
  readonly fillColor = signal<string>('#fef08a');
  readonly fonts = FONT_FAMILIES;

  readonly baseTabs = [
    'File',
    'Home',
    'Insert',
    'Draw',
    'Page Layout',
    'Formulas',
    'Data',
    'View',
  ];

  readonly numberFormats: { id: NumberFormat; label: string }[] = [
    { id: 'general', label: 'General' },
    { id: 'currency', label: '$' },
    { id: 'percent', label: '%' },
    { id: 'comma', label: '1,000' },
  ];

  visibleTabs(hasChart: boolean): string[] {
    return hasChart ? [...this.baseTabs, 'Chart Design'] : this.baseTabs;
  }

  tabLabel(tab: string): string {
    const entry = EXCEL_TAB_LABELS[tab] ?? EXCEL_TAB_LABELS['Home'];
    return this.i18n.currentLang() === 'es' ? entry.es : entry.en;
  }

  toggleTabPicker(): void {
    this.tabPickerOpen.update((v) => !v);
  }

  selectTabFromMenu(tab: string): void {
    this.editor().activeRibbonTab = tab;
    this.tabPickerOpen.set(false);
    if (this.sheetState() === 'collapsed') {
      this.sheetState.set('half');
    }
  }

  activeFontLabel(raw: string | undefined): string {
    const cleaned = (raw || '').replace(/['"]/g, '').split(',')[0].trim();
    return cleaned || 'Calibri';
  }

  activeFontValue(raw: string | undefined): string {
    const label = this.activeFontLabel(raw).toLowerCase();
    const match = this.fonts.find(
      (f) => f.value === raw || f.label.toLowerCase() === label || f.value.toLowerCase().includes(label),
    );
    return match ? match.value : (raw || this.fonts[2].value);
  }

  hasFontOption(raw: string | undefined): boolean {
    const label = this.activeFontLabel(raw).toLowerCase();
    return this.fonts.some(
      (f) => f.value === raw || f.label.toLowerCase() === label || f.value.toLowerCase().includes(label),
    );
  }

  stepFontSize(delta: number): void {
    const current = Number(this.editor().activeCellStyle?.fontSize) || 11;
    const next = Math.max(8, Math.min(72, current + delta));
    this.editor().applyStyleChange({ fontSize: next });
  }

  onColorInput(prop: 'textColor' | 'bgColor', event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    if (prop === 'textColor') this.textColor.set(value);
    else this.fillColor.set(value);
    this.editor().applyStyleChange({ [prop]: value });
  }

  onSheetMouseDown(event: MouseEvent): void {
    const target = event.target as HTMLElement | null;
    if (target && (target.tagName === 'SELECT' || target.tagName === 'INPUT' || target.closest('select, input'))) {
      return;
    }
    event.preventDefault();
  }
}
