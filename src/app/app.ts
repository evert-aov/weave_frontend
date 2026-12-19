import { Component, HostListener, inject, signal } from '@angular/core';
import { NavigationCancel, NavigationEnd, NavigationError, NavigationStart, Router, RouterOutlet } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ThemeService } from './core/services/theme.service';
import { I18nService } from './core/services/i18n.service';

/**
 * Componente raíz de la aplicación Weave.
 */
@Component({
  selector: 'app-root',
  standalone: true,
  imports: [RouterOutlet],
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class App {
  readonly themeService = inject(ThemeService);
  readonly i18n = inject(I18nService);
  readonly isNavigating = signal(true);

  private isTauriRuntime(): boolean {
    return (
      typeof window !== 'undefined' &&
      typeof (window as { __TAURI_INTERNALS__?: { invoke?: unknown } }).__TAURI_INTERNALS__?.invoke === 'function'
    );
  }

  constructor() {
    inject(Router).events.pipe(takeUntilDestroyed()).subscribe(event => {
      if (event instanceof NavigationStart) this.isNavigating.set(true);
      if (event instanceof NavigationEnd || event instanceof NavigationCancel || event instanceof NavigationError) {
        this.isNavigating.set(false);
      }
    });
  }

  @HostListener('window:keydown', ['$event'])
  preventBackspaceHistoryNavigation(event: KeyboardEvent): void {
    if (this.isTauriRuntime()) {
      const key = event.key.toLowerCase();
      if (event.key === 'F5' || ((event.ctrlKey || event.metaKey) && key === 'r')) {
        event.preventDefault();
        return;
      }
    }
    if (event.key === 'Backspace') {
      const target = event.target as HTMLElement | null;
      if (!target) return;
      const isInput =
        target.tagName === 'INPUT' || target.tagName === 'TEXTAREA';
      const isEditable =
        target.isContentEditable ||
        Boolean(target.closest('[contenteditable="true"]'));
      if (!isInput && !isEditable) {
        event.preventDefault();
      }
    }
  }

  @HostListener('window:contextmenu', ['$event'])
  preventTauriNativeContextMenu(event: MouseEvent): void {
    if (!this.isTauriRuntime()) return;
    const target = event.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) {
      return;
    }
    event.preventDefault();
  }
}
