import { LucideDynamicIcon, provideLucideIcons } from '../../../../shared/components/ng-lucide-icon.directive';
import { Component, EventEmitter, HostListener, Input, Output, inject } from '@angular/core';
import { lucideSigma, lucideStar, lucideCoins, lucideFileText, lucideClock, lucideSearch, lucideTag, lucideTable, lucideGitBranch, lucideX, lucideTriangleAlert, lucideCalculator, lucideEye, lucideChevronDown, lucidePlus, lucideTrash2 } from '@ng-icons/lucide';
import { I18nService } from '../../../../core/services/i18n.service';
import { EXCEL_FUNCTIONS } from '../../constants/excel.constants';
import type { ExcelFunctionInfo } from '../../models/excel.model';

interface FormulaTool {
  label: string;
  es: string;
  icon?: string;
  symbol?: string;
  action?: string;
  category?: string;
  disabled?: boolean;
  dropdown?: boolean;
}

export interface FormulaErrorEntry {
  cellId: string;
  value: string;
  formula: string;
}

export interface WatchedCellEntry {
  cellId: string;
  formula: string;
  value: string | number;
}

@Component({
  selector: 'app-excel-formulas-toolbar',
  standalone: true,
  imports: [LucideDynamicIcon],
  providers: [
    provideLucideIcons({
      lucideSigma, lucideStar, lucideCoins, lucideFileText, lucideClock,
      lucideSearch, lucideTag, lucideTable, lucideGitBranch, lucideX,
      lucideTriangleAlert, lucideCalculator, lucideEye, lucideChevronDown,
      lucidePlus, lucideTrash2,
    }),
  ],
  templateUrl: './excel-formulas-toolbar.component.html',
  styleUrl: './excel-formulas-toolbar.component.css',
})
export class ExcelFormulasToolbarComponent {
  @Input() showFormulas = false;
  @Input() activeCellId = 'A1';
  @Input() activeCellFormula = '';
  @Input() activeCellValue: string | number = '';
  @Input() formulaErrors: FormulaErrorEntry[] = [];

  @Output() openNames = new EventEmitter<void>();
  @Output() openFunctions = new EventEmitter<void>();
  @Output() insertFormula = new EventEmitter<string>();
  @Output() autoSum = new EventEmitter<string>();
  @Output() toggleFormulas = new EventEmitter<void>();
  @Output() traceReference = new EventEmitter<'precedents' | 'dependents'>();
  @Output() clearTrace = new EventEmitter<void>();
  @Output() editFormula = new EventEmitter<boolean>();
  @Output() recalculate = new EventEmitter<void>();
  @Output() checkErrors = new EventEmitter<void>();
  @Output() selectCellId = new EventEmitter<string>();

  readonly i18n = inject(I18nService);

  openMenu: 'none' | 'autosum' | 'category' | 'errors' | 'evaluate' | 'watch' | 'calc' = 'none';
  activeCategory: string | null = null;
  activeCategoryLabel = '';
  menuTop = 0;
  menuLeft = 0;
  watchedCells: WatchedCellEntry[] = [];

  readonly autoSumOptions = [
    { fn: 'SUMA', es: 'Suma', en: 'Sum' },
    { fn: 'PROMEDIO', es: 'Promedio', en: 'Average' },
    { fn: 'CONTAR', es: 'Contar números', en: 'Count Numbers' },
    { fn: 'MAX', es: 'Máx', en: 'Max' },
    { fn: 'MIN', es: 'Mín', en: 'Min' },
  ];

  color(tool: FormulaTool): string {
    const colors: Record<string, string> = {
      'Insert Function': '#38bdf8', AutoSum: '#fbbf24', 'Recently Used': '#38bdf8',
      Financial: '#34d399', Logical: '#a78bfa', Text: '#38bdf8', 'Date & Time': '#fb7185',
      'Lookup & Reference': '#38bdf8', 'Math & Trig': '#34d399', 'More Functions': '#fb7185',
      'Define Name': '#fbbf24', 'Use in Formula': '#94a3b8', 'Create from Selection': '#38bdf8',
      'Trace Precedents': '#38bdf8', 'Trace Dependents': '#38bdf8', 'Remove Arrows': '#fb7185',
      'Show Formulas': '#38bdf8', 'Error Checking': '#fbbf24', 'Evaluate Formula': '#a78bfa',
    };
    return colors[tool.label] || '#38bdf8';
  }

  label(tool: FormulaTool): string {
    return this.i18n.currentLang() === 'es' ? tool.es : tool.label;
  }

  get isEs(): boolean {
    return this.i18n.currentLang() === 'es';
  }

  get categoryFunctions(): ExcelFunctionInfo[] {
    if (!this.activeCategory) return EXCEL_FUNCTIONS.slice(0, 12);
    if (this.activeCategory === '__more__') return EXCEL_FUNCTIONS.filter((f) => f.category === 'Estadísticas');
    return EXCEL_FUNCTIONS.filter((f) => f.category === this.activeCategory);
  }

  readonly library: FormulaTool[] = [
    { label: 'Insert Function', es: 'Insertar función', symbol: 'fx' },
    { label: 'AutoSum', es: 'Autosuma', icon: 'sigma', action: 'sum', dropdown: true },
    { label: 'Recently Used', es: 'Usadas recientemente', icon: 'star', action: 'category', category: '', dropdown: true },
    { label: 'Financial', es: 'Financieras', icon: 'coins', action: 'category', category: 'Financieras', dropdown: true },
    { label: 'Logical', es: 'Lógicas', icon: 'file-text', action: 'category', category: 'Lógicas', dropdown: true },
    { label: 'Text', es: 'Texto', symbol: 'A', action: 'category', category: 'Texto', dropdown: true },
    { label: 'Date & Time', es: 'Fecha y hora', icon: 'clock', action: 'category', category: 'Fecha y hora', dropdown: true },
    { label: 'Lookup & Reference', es: 'Búsqueda y referencia', icon: 'search', action: 'category', category: 'Búsqueda y referencia', dropdown: true },
    { label: 'Math & Trig', es: 'Matemáticas y trigonometría', symbol: 'θ', action: 'category', category: 'Matemáticas y trigonometría', dropdown: true },
    { label: 'More Functions', es: 'Más funciones', symbol: '⋯', action: 'category', category: '__more__', dropdown: true },
  ];

  readonly names: FormulaTool[] = [
    { label: 'Define Name', es: 'Definir nombre', icon: 'tag', action: 'names' },
    { label: 'Use in Formula', es: 'Usar en fórmula', icon: 'tag', action: 'names' },
    { label: 'Create from Selection', es: 'Crear desde la selección', icon: 'table', action: 'names' },
  ];

  readonly tracing: FormulaTool[] = [
    { label: 'Trace Precedents', es: 'Rastrear precedentes', icon: 'git-branch', action: 'trace-precedents' },
    { label: 'Trace Dependents', es: 'Rastrear dependientes', icon: 'git-branch', action: 'trace-dependents' },
    { label: 'Remove Arrows', es: 'Quitar flechas', icon: 'x', action: 'stop-edit' },
  ];

  readonly auditing: FormulaTool[] = [
    { label: 'Show Formulas', es: 'Mostrar fórmulas', symbol: 'fx', action: 'show' },
    { label: 'Error Checking', es: 'Comprobación de errores', icon: 'triangle-alert', action: 'errors' },
    { label: 'Evaluate Formula', es: 'Evaluar fórmula', icon: 'calculator', action: 'evaluate' },
  ];

  private positionMenu(event?: MouseEvent, width = 260): void {
    const target = event?.currentTarget as HTMLElement | null;
    if (!target) return;
    const rect = target.getBoundingClientRect();
    const maxLeft = typeof window !== 'undefined' ? window.innerWidth - width - 8 : rect.left;
    this.menuTop = Math.round(rect.bottom + 4);
    this.menuLeft = Math.round(Math.max(8, Math.min(rect.left, maxLeft)));
  }

  toggleMenu(
    menu: 'autosum' | 'errors' | 'evaluate' | 'watch' | 'calc',
    event?: MouseEvent
  ): void {
    event?.stopPropagation();
    if (this.openMenu === menu) {
      this.closeMenus();
      return;
    }
    if (menu === 'errors') this.checkErrors.emit();
    this.positionMenu(event, menu === 'watch' ? 280 : 260);
    this.openMenu = menu;
  }

  closeMenus(): void {
    this.openMenu = 'none';
    this.activeCategory = null;
  }

  insertFunctionName(fn: ExcelFunctionInfo): void {
    const name = this.isEs ? fn.nameEs : fn.nameEn;
    this.insertFormula.emit(`=${name}(`);
    this.closeMenus();
  }

  addCurrentCellToWatch(): void {
    const id = this.activeCellId || 'A1';
    const existing = this.watchedCells.find((w) => w.cellId === id);
    if (existing) {
      existing.formula = this.activeCellFormula;
      existing.value = this.activeCellValue;
      return;
    }
    this.watchedCells = [
      ...this.watchedCells,
      { cellId: id, formula: this.activeCellFormula, value: this.activeCellValue },
    ];
  }

  removeWatch(cellId: string): void {
    this.watchedCells = this.watchedCells.filter((w) => w.cellId !== cellId);
  }

  jumpToCell(cellId: string): void {
    this.selectCellId.emit(cellId);
    this.closeMenus();
  }

  run(tool: FormulaTool, event?: MouseEvent): void {
    if (tool.disabled) return;
    switch (tool.action) {
      case 'names': this.closeMenus(); this.openNames.emit(); break;
      case 'sum': this.toggleMenu('autosum', event); break;
      case 'category':
        event?.stopPropagation();
        if (this.openMenu === 'category' && this.activeCategory === (tool.category ?? '')) {
          this.closeMenus();
        } else {
          this.activeCategory = tool.category ?? '';
          this.activeCategoryLabel = this.label(tool);
          this.positionMenu(event, 270);
          this.openMenu = 'category';
        }
        break;
      case 'show': this.closeMenus(); this.toggleFormulas.emit(); break;
      case 'trace-precedents': this.closeMenus(); this.traceReference.emit('precedents'); break;
      case 'trace-dependents': this.closeMenus(); this.traceReference.emit('dependents'); break;
      case 'errors': this.toggleMenu('errors', event); break;
      case 'evaluate': this.toggleMenu('evaluate', event); break;
      case 'edit': this.closeMenus(); this.editFormula.emit(true); break;
      case 'stop-edit': this.closeMenus(); this.clearTrace.emit(); break;
      default: this.closeMenus(); this.openFunctions.emit();
    }
  }

  @HostListener('document:mousedown', ['$event'])
  onDocumentClick(event: MouseEvent): void {
    const target = event.target as HTMLElement;
    if (!target.closest('.formula-popover') && !target.closest('.formula-popover-trigger')) {
      this.closeMenus();
    }
  }

  @HostListener('window:resize')
  onResize(): void {
    this.closeMenus();
  }
}
