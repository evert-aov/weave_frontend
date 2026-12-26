import { Injectable, signal } from '@angular/core';

export interface MobileEditorHeaderActions {
  /** Subtítulo opcional (ej. "Local • 16.8k palabras" o "3 hojas"). */
  subtitle?: string;
  canUndo?: boolean;
  canRedo?: boolean;
  onUndo?: () => void;
  onRedo?: () => void;
  onSearch?: () => void;
}

/**
 * Permite que el editor activo registre acciones rápidas (Deshacer, Rehacer, Buscar, subtítulo)
 * para mostrarlas en la cabecera móvil unificada sin acoplar DocumentTabs con cada motor.
 */
@Injectable({ providedIn: 'root' })
export class MobileEditorHeaderService {
  readonly actions = signal<MobileEditorHeaderActions | null>(null);
  private ownerToken: symbol | null = null;

  register(owner: symbol, actions: MobileEditorHeaderActions): void {
    this.ownerToken = owner;
    this.actions.set(actions);
  }

  update(owner: symbol, patch: Partial<MobileEditorHeaderActions>): void {
    if (this.ownerToken !== owner) return;
    this.actions.update((current) => ({ ...(current ?? {}), ...patch }));
  }

  clear(owner: symbol): void {
    if (this.ownerToken !== owner) return;
    this.ownerToken = null;
    this.actions.set(null);
  }
}
