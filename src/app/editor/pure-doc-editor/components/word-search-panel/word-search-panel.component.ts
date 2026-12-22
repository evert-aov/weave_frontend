import { LucideDynamicIcon, provideLucideIcons } from '../../../../shared/components/ng-lucide-icon.directive';
import { AfterViewInit, ChangeDetectionStrategy, Component, ElementRef, inject, input, output, viewChild } from '@angular/core';
import { lucideX, lucideChevronUp, lucideChevronDown } from '@ng-icons/lucide';
import { I18nService } from '../../../../core/services/i18n.service';

export interface WordSearchConfig { query: string; replacement: string; matchCase: boolean; wholeWord: boolean; }
export type WordSearchAction = 'close' | 'next' | 'previous' | 'replace' | 'all';

@Component({
  selector: 'app-word-search-panel',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [LucideDynamicIcon],
  providers: [provideLucideIcons({ lucideX, lucideChevronUp, lucideChevronDown })],
  templateUrl: './word-search-panel.component.html',
  styleUrl: './word-search-panel.component.css',
})
export class WordSearchPanelComponent implements AfterViewInit {
  readonly i18n = inject(I18nService, { optional: true });

  t(key: string, params?: Record<string, string | number>): string {
    return this.i18n?.t ? this.i18n.t(key, params) : key;
  }

  readonly darkMode = input(false);
  readonly mode = input<'find' | 'replace'>('find');
  readonly query = input('');
  readonly replacement = input('');
  readonly matchCase = input(false);
  readonly wholeWord = input(false);
  readonly status = input('');
  readonly change = output<Partial<WordSearchConfig>>();
  readonly action = output<WordSearchAction>();
  readonly queryInput = viewChild<ElementRef<HTMLInputElement>>('queryInput');
  ngAfterViewInit(): void { const el = this.queryInput()?.nativeElement; el?.focus(); el?.select(); }
  keepSelection(event: MouseEvent): void { if ((event.target as Element).closest('button')) event.preventDefault(); }
}
