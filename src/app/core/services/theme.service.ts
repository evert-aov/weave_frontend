import { Injectable, computed, effect, signal } from '@angular/core';

export type ThemeMode = 'system' | 'light' | 'dark';

const STORAGE_KEY = 'weave_theme';

function readInitialMode(): ThemeMode {
  if (typeof localStorage === 'undefined') return 'system';
  const stored = localStorage.getItem(STORAGE_KEY);
  if (stored === 'light' || stored === 'dark' || stored === 'system') {
    return stored;
  }
  return 'system';
}

function readSystemPrefersDark(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

/**
 * Servicio para gestionar el tema de Weave en modo sistema (automático), claro u oscuro.
 */
@Injectable({
  providedIn: 'root',
})
export class ThemeService {
  readonly mode = signal<ThemeMode>(readInitialMode());
  private readonly systemPrefersDark = signal<boolean>(readSystemPrefersDark());

  readonly isDark = computed<boolean>(() => {
    const mode = this.mode();
    if (mode === 'dark') return true;
    if (mode === 'light') return false;
    return this.systemPrefersDark();
  });

  constructor() {
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      const mql = window.matchMedia('(prefers-color-scheme: dark)');
      const onChange = (event: MediaQueryListEvent) => {
        this.systemPrefersDark.set(event.matches);
      };
      if (typeof mql.addEventListener === 'function') {
        mql.addEventListener('change', onChange);
      } else if (typeof mql.addListener === 'function') {
        mql.addListener(onChange);
      }
    }

    effect(() => {
      const mode = this.mode();
      const dark = this.isDark();
      if (typeof document !== 'undefined') {
        document.body.classList.toggle('dark', dark);
        document.documentElement.style.colorScheme = dark ? 'dark' : 'light';
      }
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(STORAGE_KEY, mode);
      }
    });
  }

  setMode(mode: ThemeMode): void {
    this.mode.set(mode);
  }

  cycleTheme(): void {
    const current = this.mode();
    this.mode.set(current === 'system' ? 'light' : current === 'light' ? 'dark' : 'system');
  }

  /**
   * Alterna entre modo oscuro y claro.
   */
  toggleTheme(): void {
    this.mode.set(this.isDark() ? 'light' : 'dark');
  }

  /**
   * Establece explícitamente el modo oscuro o claro.
   */
  setDark(dark: boolean): void {
    this.mode.set(dark ? 'dark' : 'light');
  }
}
