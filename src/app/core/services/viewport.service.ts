import { Injectable, OnDestroy, computed, signal } from '@angular/core';

export const MOBILE_BREAKPOINT_PX = 768;
export const TABLET_BREAKPOINT_PX = 1024;
const KEYBOARD_HEIGHT_THRESHOLD_PX = 140;

/**
 * Servicio centralizado de viewport responsivo y teclado virtual.
 * Expone signals reactivos para adaptar el shell y los editores en móvil/tablet/escritorio.
 */
@Injectable({ providedIn: 'root' })
export class ViewportService implements OnDestroy {
  readonly width = signal<number>(this.readWindowWidth());
  readonly height = signal<number>(this.readWindowHeight());
  readonly keyboardHeight = signal<number>(0);

  readonly isMobile = computed<boolean>(() => this.width() < MOBILE_BREAKPOINT_PX);
  readonly isTablet = computed<boolean>(
    () => this.width() >= MOBILE_BREAKPOINT_PX && this.width() <= TABLET_BREAKPOINT_PX,
  );
  readonly isDesktop = computed<boolean>(() => this.width() > TABLET_BREAKPOINT_PX);
  readonly isCompact = computed<boolean>(() => this.width() <= TABLET_BREAKPOINT_PX);
  readonly keyboardOpen = computed<boolean>(() => this.keyboardHeight() >= KEYBOARD_HEIGHT_THRESHOLD_PX);
  readonly isTouchDevice = signal<boolean>(this.detectTouchDevice());

  private baselineHeight = this.readWindowHeight();
  private lastWidth = this.readWindowWidth();
  private readonly onResizeBound = () => this.syncViewport();
  private readonly onVisualViewportBound = () => this.syncVisualViewport();

  constructor() {
    if (typeof window !== 'undefined') {
      window.addEventListener('resize', this.onResizeBound, { passive: true });
      window.addEventListener('orientationchange', this.onResizeBound, { passive: true });
      window.visualViewport?.addEventListener('resize', this.onVisualViewportBound, { passive: true });
      window.visualViewport?.addEventListener('scroll', this.onVisualViewportBound, { passive: true });
      this.syncViewport();
    }
  }

  ngOnDestroy(): void {
    if (typeof window !== 'undefined') {
      window.removeEventListener('resize', this.onResizeBound);
      window.removeEventListener('orientationchange', this.onResizeBound);
      window.visualViewport?.removeEventListener('resize', this.onVisualViewportBound);
      window.visualViewport?.removeEventListener('scroll', this.onVisualViewportBound);
    }
  }

  syncViewport(): void {
    const nextWidth = this.readWindowWidth();
    const nextHeight = this.readWindowHeight();
    if (Math.abs(nextWidth - this.lastWidth) > 20) {
      this.lastWidth = nextWidth;
      this.baselineHeight = nextHeight;
    } else if (nextHeight > this.baselineHeight) {
      this.baselineHeight = nextHeight;
    }
    this.width.set(nextWidth);
    this.height.set(nextHeight);
    this.syncVisualViewport();
  }

  private syncVisualViewport(): void {
    if (typeof window === 'undefined') {
      this.keyboardHeight.set(0);
      return;
    }
    const vv = window.visualViewport;
    const vvHeight = vv ? vv.height : window.innerHeight;
    const vvOffsetTop = vv ? vv.offsetTop : 0;
    if (vvHeight > this.baselineHeight) {
      this.baselineHeight = vvHeight;
    }
    const visualDelta = Math.max(0, Math.round(window.innerHeight - vvHeight - vvOffsetTop));
    const baselineDelta = Math.max(0, Math.round(this.baselineHeight - vvHeight));
    const delta = Math.max(visualDelta, baselineDelta);
    const isKbOpen = delta >= KEYBOARD_HEIGHT_THRESHOLD_PX;
    this.keyboardHeight.set(isKbOpen ? delta : 0);

    if (typeof document !== 'undefined') {
      if (this.width() < MOBILE_BREAKPOINT_PX && vvHeight > 0) {
        document.documentElement.style.setProperty('--app-viewport-height', `${Math.round(vvHeight)}px`);
      } else {
        document.documentElement.style.removeProperty('--app-viewport-height');
      }
    }
  }

  private readWindowWidth(): number {
    return typeof window !== 'undefined' ? window.innerWidth : 1280;
  }

  private readWindowHeight(): number {
    return typeof window !== 'undefined' ? window.innerHeight : 800;
  }

  private detectTouchDevice(): boolean {
    if (typeof window === 'undefined') return false;
    return 'ontouchstart' in window || navigator.maxTouchPoints > 0;
  }
}
