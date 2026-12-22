import { LucideDynamicIcon, provideLucideIcons } from '../../../../shared/components/ng-lucide-icon.directive';
import { Component, EventEmitter, Input, Output, inject, HostListener } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import {
  createDefaultPageLayoutConfig,
  EmbeddedChart,
  PageLayoutConfig,
  PageMarginsId,
  PageOrientation,
  PageSizeId,
} from '../../models/excel.model';
import { EXCEL_THEME_PRESETS, type ExcelThemePreset } from '../../constants/excel-themes.constants';
import { ThemeService } from '../../../../core/services/theme.service';
import { lucideLayout, lucideFileText, lucideMaximize2, lucidePrinter, lucideScissors, lucideImage, lucideChevronDown, lucideChevronUp, lucideLayers, lucideMousePointer, lucideGroup, lucideRotateCw, lucideArrowUpRight, lucideTrash2 } from '@ng-icons/lucide';

export type ThemePreset = ExcelThemePreset;
export const THEME_PRESETS: readonly ThemePreset[] = EXCEL_THEME_PRESETS;

@Component({
  selector: 'app-excel-page-layout-toolbar',
  standalone: true,
  imports: [CommonModule, FormsModule, LucideDynamicIcon],
  providers: [
    provideLucideIcons({
      lucideLayout,
      lucideFileText,
      lucideMaximize2,
      lucidePrinter,
      lucideScissors,
      lucideImage,
      lucideChevronDown,
      lucideChevronUp,
      lucideLayers,
      lucideMousePointer,
      lucideGroup,
      lucideRotateCw,
      lucideArrowUpRight,
      lucideTrash2 }),
  ],
  templateUrl: './excel-page-layout-toolbar.component.html',
  styleUrls: ['./excel-page-layout-toolbar.component.css'],
})
export class ExcelPageLayoutToolbarComponent {
  @Input() config: PageLayoutConfig = createDefaultPageLayoutConfig();
  @Input() showGridlines = true;
  @Input() showHeadings = true;
  @Input() zoom = 100;
  @Input() hasSelectedChart = false;
  @Input() selectedChart: EmbeddedChart | null = null;
  @Input() charts: EmbeddedChart[] = [];

  @Output() updateConfig = new EventEmitter<Partial<PageLayoutConfig>>();
  @Output() toggleGridlines = new EventEmitter<boolean>();
  @Output() toggleHeadings = new EventEmitter<boolean>();
  @Output() changeZoom = new EventEmitter<number>();
  @Output() setPrintArea = new EventEmitter<void>();
  @Output() clearPrintArea = new EventEmitter<void>();
  @Output() bringChartForward = new EventEmitter<void>();
  @Output() sendChartBackward = new EventEmitter<void>();
  @Output() rotateChart = new EventEmitter<void>();
  @Output() groupChart = new EventEmitter<void>();
  @Output() selectChartById = new EventEmitter<string>();
  @Output() deleteChartById = new EventEmitter<string>();

  readonly themeService = inject(ThemeService);
  readonly themePresets = THEME_PRESETS;
  readonly Math = Math;

  openMenu: 'none' | 'themes' | 'margins' | 'orientation' | 'size' | 'printArea' | 'background' | 'selectionPane' = 'none';
  menuTop = 0;
  menuLeft = 0;

  readonly marginsOptions: { id: PageMarginsId; label: string; desc: string }[] = [
    { id: 'normal', label: 'Normal', desc: 'Sup/Inf: 1.91 cm · Izq/Der: 1.78 cm' },
    { id: 'wide', label: 'Wide (Ancho)', desc: 'Sup/Inf: 2.54 cm · Izq/Der: 2.54 cm' },
    { id: 'narrow', label: 'Narrow (Estrecho)', desc: 'Sup/Inf: 1.91 cm · Izq/Der: 0.64 cm' },
  ];

  readonly orientationOptions: { id: PageOrientation; label: string }[] = [
    { id: 'portrait', label: 'Portrait (Vertical)' },
    { id: 'landscape', label: 'Landscape (Horizontal)' },
  ];

  readonly sizeOptions: { id: PageSizeId; label: string; dim: string }[] = [
    { id: 'letter', label: 'Letter (Carta)', dim: '21.59 cm x 27.94 cm' },
    { id: 'a4', label: 'A4', dim: '21 cm x 29.7 cm' },
    { id: 'legal', label: 'Legal (Oficio)', dim: '21.59 cm x 35.56 cm' },
  ];

  readonly scaleAxisOptions: Array<{
    key: 'widthPages' | 'heightPages';
    icon: string;
    label: string;
  }> = [
    { key: 'widthPages', icon: '↔', label: 'Width:' },
    { key: 'heightPages', icon: '↕', label: 'Height:' },
  ];

  onScaleAxisChange(key: 'widthPages' | 'heightPages', value: string): void {
    this.updateConfig.emit(key === 'widthPages' ? { widthPages: value } : { heightPages: value });
  }

  readonly backgroundOptions: { label: string; url: string | null }[] = [
    { label: 'Sin fondo (Blanco limpio)', url: null },
    { label: 'Cuadrícula Técnica Suave', url: 'https://picsum.photos/id/106/1200/800' },
    { label: 'Textura Papel Ejecutivo', url: 'https://picsum.photos/id/24/1200/800' },
    { label: 'Paisaje Minimalista', url: 'https://picsum.photos/id/1015/1200/800' },
  ];

  toggleMenu(menu: 'themes' | 'margins' | 'orientation' | 'size' | 'printArea' | 'background' | 'selectionPane', event?: MouseEvent): void {
    if (event) {
      event.stopPropagation();
      const target = event.currentTarget as HTMLElement | null;
      if (target) {
        const rect = target.getBoundingClientRect();
        const menuWidth = 224;
        const maxLeft = typeof window !== 'undefined' ? window.innerWidth - menuWidth - 8 : rect.left;
        this.menuTop = Math.round(rect.bottom + 4);
        this.menuLeft = Math.round(Math.max(8, Math.min(rect.left, maxLeft)));
      }
    }
    this.openMenu = this.openMenu === menu ? 'none' : menu;
  }

  closeMenus(): void {
    this.openMenu = 'none';
  }

  @HostListener('window:resize')
  onWindowResize(): void {
    this.closeMenus();
  }

  @HostListener('document:mousedown', ['$event'])
  onDocumentClick(event: MouseEvent): void {
    const target = event.target as HTMLElement;
    if (!target.closest('.layout-dropdown-menu') && !target.closest('.layout-dropdown-trigger')) {
      this.closeMenus();
    }
  }
}
