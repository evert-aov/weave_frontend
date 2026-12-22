import { Component, EventEmitter, Input, OnChanges, OnInit, Output, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { I18nService } from '../../../../core/services/i18n.service';
import { ModalShellComponent } from '../../../../shared/components/modal/modal-shell.component';
import { CellData, SelectionRange, Sheet, SheetGrid } from '../../models/excel.model';
import { FormulaCalculationCache } from '../../services/formula-engine.service';
import {
  buildPivotTableMatrix,
  extractPivotHeaders,
  PivotAggregation,
  PivotTableConfig,
} from '../../services/sheet-data-tools.service';

@Component({
  selector: 'app-excel-pivot-modal',
  standalone: true,
  imports: [CommonModule, FormsModule, ModalShellComponent],
  template: `
    <app-modal-shell
      [title]="isEs ? 'Crear tabla dinámica' : 'Create PivotTable'"
      icon="sheet"
      maxWidth="672px"
      (closed)="close.emit()"
    >
      <div class="p-4 space-y-3 text-xs overflow-y-auto">
        <div class="text-[11px] opacity-75">
          {{ isEs ? 'Rango origen' : 'Source range' }}: <strong class="font-mono">{{ rangeLabel }}</strong>
        </div>

        <div class="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <div>
            <label class="block font-medium mb-1 opacity-80">{{ isEs ? 'Filas (Agrupar por)' : 'Rows' }}</label>
            <select [(ngModel)]="rowCol" (ngModelChange)="refreshPreview()"
                    data-testid="pivot-row-select"
                    class="w-full px-2 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--soft)] text-[var(--text)]">
              @for (h of headers; track h.col) {
                <option [ngValue]="h.col">{{ h.label }}</option>
              }
            </select>
          </div>

          <div>
            <label class="block font-medium mb-1 opacity-80">{{ isEs ? 'Columnas (opcional)' : 'Columns (optional)' }}</label>
            <select [(ngModel)]="colCol" (ngModelChange)="refreshPreview()"
                    data-testid="pivot-col-select"
                    class="w-full px-2 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--soft)] text-[var(--text)]">
              <option [ngValue]="null">{{ isEs ? '(Ninguna)' : '(None)' }}</option>
              @for (h of headers; track h.col) {
                <option [ngValue]="h.col">{{ h.label }}</option>
              }
            </select>
          </div>

          <div>
            <label class="block font-medium mb-1 opacity-80">{{ isEs ? 'Valores' : 'Values' }}</label>
            <select [(ngModel)]="valueCol" (ngModelChange)="refreshPreview()"
                    data-testid="pivot-value-select"
                    class="w-full px-2 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--soft)] text-[var(--text)]">
              @for (h of headers; track h.col) {
                <option [ngValue]="h.col">{{ h.label }}</option>
              }
            </select>
          </div>

          <div>
            <label class="block font-medium mb-1 opacity-80">{{ isEs ? 'Cálculo' : 'Summarize by' }}</label>
            <select [(ngModel)]="aggregation" (ngModelChange)="refreshPreview()"
                    data-testid="pivot-agg-select"
                    class="w-full px-2 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--soft)] text-[var(--text)]">
              <option value="sum">{{ isEs ? 'Suma' : 'Sum' }}</option>
              <option value="count">{{ isEs ? 'Recuento' : 'Count' }}</option>
              <option value="average">{{ isEs ? 'Promedio' : 'Average' }}</option>
              <option value="min">{{ isEs ? 'Mínimo' : 'Min' }}</option>
              <option value="max">{{ isEs ? 'Máximo' : 'Max' }}</option>
            </select>
          </div>
        </div>

        <div class="flex items-center gap-4 pt-1">
          <span class="font-medium opacity-80">{{ isEs ? 'Destino' : 'Destination' }}:</span>
          <label class="flex items-center gap-1.5 cursor-pointer">
            <input type="radio" name="pivotDest" value="newSheet" [(ngModel)]="destination" class="accent-emerald-600" />
            <span>{{ isEs ? 'Nueva hoja' : 'New worksheet' }}</span>
          </label>
          <label class="flex items-center gap-1.5 cursor-pointer">
            <input type="radio" name="pivotDest" value="currentSheet" [(ngModel)]="destination" class="accent-emerald-600" />
            <span>{{ isEs ? 'Debajo / junto al rango en hoja actual' : 'Adjacent area in current sheet' }}</span>
          </label>
        </div>

        <div>
          <div class="font-medium mb-1 opacity-80">{{ isEs ? 'Vista previa' : 'Preview' }}</div>
          <div class="rounded-lg border border-[var(--border)] overflow-auto max-h-56">
            <table class="w-full text-[11px] border-collapse">
              <tbody>
                @for (row of previewMatrix; track $index; let rIdx = $index) {
                  <tr [class.font-semibold]="rIdx === 0 || rIdx === previewMatrix.length - 1"
                      [class.bg-[var(--soft)]]="rIdx === 0 || rIdx === previewMatrix.length - 1"
                      class="border-b border-[var(--border)] last:border-b-0">
                    @for (cell of row; track $index) {
                      <td class="px-2.5 py-1.5 border-r border-[var(--border)] last:border-r-0"
                          [class.text-right]="cell.style?.align === 'right'">
                        {{ cell.raw }}
                      </td>
                    }
                  </tr>
                }
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <div modalFooter class="w-full flex items-center justify-end gap-2 text-xs">
        <button type="button" (click)="close.emit()" class="px-3 py-1.5 rounded-lg border border-[var(--border)] hover:bg-[var(--soft)] cursor-pointer">
          {{ isEs ? 'Cancelar' : 'Cancel' }}
        </button>
        <button type="button"
                (click)="submit()"
                [disabled]="headers.length === 0"
                data-testid="pivot-create-btn"
                class="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-medium disabled:opacity-40 cursor-pointer">
          {{ isEs ? 'Crear tabla dinámica' : 'Create PivotTable' }}
        </button>
      </div>
    </app-modal-shell>
  `,
})
export class ExcelPivotModalComponent implements OnInit, OnChanges {
  @Input({ required: true }) grid!: SheetGrid;
  @Input({ required: true }) range!: SelectionRange;
  @Input() sheets: Sheet[] = [];
  @Input() activeSheet?: Sheet;
  @Input() calculationCache?: FormulaCalculationCache;
  @Input() rangeLabel = 'A1';

  @Output() createPivot = new EventEmitter<PivotTableConfig>();
  @Output() close = new EventEmitter<void>();

  readonly i18n = inject(I18nService);

  headers: { col: number; label: string }[] = [];
  rowCol = 0;
  colCol: number | null = null;
  valueCol = 0;
  aggregation: PivotAggregation = 'sum';
  destination: 'newSheet' | 'currentSheet' = 'newSheet';
  previewMatrix: CellData[][] = [];

  get isEs(): boolean {
    return this.i18n.currentLang() === 'es';
  }

  ngOnInit(): void {
    this.initFields();
  }

  ngOnChanges(): void {
    this.initFields();
  }

  private initFields(): void {
    if (!this.grid || !this.range) return;
    this.headers = extractPivotHeaders(
      this.grid,
      this.range,
      this.sheets,
      this.activeSheet,
      this.calculationCache
    );
    if (this.headers.length > 0) {
      if (!this.headers.some((h) => h.col === this.rowCol)) {
        this.rowCol = this.headers[0].col;
      }
      if (!this.headers.some((h) => h.col === this.valueCol)) {
        this.valueCol = this.headers[this.headers.length - 1].col;
      }
    }
    this.refreshPreview();
  }

  refreshPreview(): void {
    if (!this.headers.length) {
      this.previewMatrix = [];
      return;
    }
    this.previewMatrix = buildPivotTableMatrix(
      this.grid,
      {
        range: this.range,
        rowCol: this.rowCol,
        colCol: this.colCol,
        valueCol: this.valueCol,
        aggregation: this.aggregation,
        destination: this.destination,
      },
      this.sheets,
      this.activeSheet,
      this.calculationCache,
      this.isEs ? 'es' : 'en'
    ).matrix;
  }

  submit(): void {
    this.createPivot.emit({
      range: this.range,
      rowCol: this.rowCol,
      colCol: this.colCol,
      valueCol: this.valueCol,
      aggregation: this.aggregation,
      destination: this.destination,
    });
    this.close.emit();
  }
}
