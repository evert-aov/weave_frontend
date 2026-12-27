/**
 * Planificador que desacopla los listeners de Yjs/Awareness del bucle de renderizado.
 * Acumula múltiples deltas/regiones sucias y ejecuta un único callback por frame RAF.
 */
export class RafDirtyScheduler {
  isDirty = false;
  readonly dirtyRegions = new Set<string>();

  private rafId: number | null = null;
  private timerId: ReturnType<typeof setTimeout> | null = null;
  private destroyed = false;

  constructor(private readonly onFlush: (regions: ReadonlySet<string>) => void) {}

  markDirty(region = 'all'): void {
    if (this.destroyed) return;
    this.isDirty = true;
    this.dirtyRegions.add(region);
    if (this.rafId !== null || this.timerId !== null) return;

    if (typeof requestAnimationFrame === 'function') {
      this.rafId = requestAnimationFrame(() => {
        this.rafId = null;
        this.flush();
      });
    } else {
      this.timerId = setTimeout(() => {
        this.timerId = null;
        this.flush();
      }, 16);
    }
  }

  private flush(): void {
    if (this.destroyed || !this.isDirty) return;
    const snapshot = new Set(this.dirtyRegions);
    this.dirtyRegions.clear();
    this.isDirty = false;
    this.onFlush(snapshot);
  }

  destroy(): void {
    this.destroyed = true;
    this.isDirty = false;
    this.dirtyRegions.clear();
    if (this.rafId !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.timerId !== null) {
      clearTimeout(this.timerId);
      this.timerId = null;
    }
  }
}
