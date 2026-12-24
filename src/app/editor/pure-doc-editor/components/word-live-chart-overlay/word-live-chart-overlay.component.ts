import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  Input,
  OnChanges,
  Output,
  inject,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { I18nService } from '../../../../core/services/i18n.service';
import type { EmbeddedChart, Sheet, SheetGrid } from '../../../pure-sheet-editor/models/excel.model';
import { bindWorkbookFormulaContext } from '../../../pure-sheet-editor/services/formula-engine.service';
import { ExcelChartRendererComponent } from '../../../pure-sheet-editor/components/excel-chart-renderer/excel-chart-renderer.component';

interface SavedSheetStateLike {
  sheets?: Sheet[];
  activeSheetId?: string;
}

interface ResolvedLiveChart {
  chart: EmbeddedChart;
  sourceGrid: SheetGrid;
}

@Component({
  selector: 'app-word-live-chart-overlay',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule, ExcelChartRendererComponent],
  templateUrl: './word-live-chart-overlay.component.html',
  styleUrl: './word-live-chart-overlay.component.css',
})
export class WordLiveChartOverlayComponent implements OnChanges {
  @Input({ required: true }) sheetId!: string;
  @Input() savedState: unknown;
  @Input() logicalWidth = 600;
  @Input() logicalHeight = 360;
  @Input() zoom = 1;
  @Input() readOnly = false;
  @Input() darkMode = false;

  @Output() editChart = new EventEmitter<string>();
  @Output() selectChart = new EventEmitter<void>();

  private readonly i18n = inject(I18nService, { optional: true });

  readonly resolved = signal<ResolvedLiveChart | null>(null);
  readonly revision = signal(0);

  t(key: string, fallback: string): string {
    return this.i18n?.tf ? this.i18n.tf(key, fallback) : fallback;
  }

  ngOnChanges(): void {
    const next = this.resolveChart(this.savedState as SavedSheetStateLike | undefined);
    this.resolved.set(next);
    if (next) {
      this.revision.update((v) => v + 1);
    }
  }

  onPointerDown(event: PointerEvent): void {
    event.stopPropagation();
    this.selectChart.emit();
  }

  onDoubleClick(event: MouseEvent): void {
    if (this.readOnly) return;
    event.preventDefault();
    event.stopPropagation();
    this.editChart.emit(this.sheetId);
  }

  onEditClick(event: MouseEvent): void {
    event.preventDefault();
    event.stopPropagation();
    this.editChart.emit(this.sheetId);
  }

  private resolveChart(state?: SavedSheetStateLike): ResolvedLiveChart | null {
    const sheets = state?.sheets;
    if (!Array.isArray(sheets) || !sheets.length) return null;
    const activeSheet =
      sheets.find((s) => s.id === state?.activeSheetId) ||
      sheets.find((s) => s.charts && s.charts.length > 0) ||
      sheets[0];
    const chart =
      activeSheet?.charts?.[0] ||
      sheets.find((s) => s.charts && s.charts.length > 0)?.charts?.[0];
    if (!chart) return null;

    bindWorkbookFormulaContext(sheets);
    const sourceSheet = chart.sourceSheetId
      ? sheets.find((s) => s.id === chart.sourceSheetId) || activeSheet
      : activeSheet?.type === 'grid' && Object.keys(activeSheet.data || {}).length > 0
        ? activeSheet
        : sheets.find((s) => s.type === 'grid' && Object.keys(s.data || {}).length > 0) || sheets[0];

    return {
      chart,
      sourceGrid: sourceSheet?.data || activeSheet?.data || {},
    };
  }
}
