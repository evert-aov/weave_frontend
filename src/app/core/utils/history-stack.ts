/**
 * Pila genérica Undo/Redo reutilizable para editores con snapshots (PDF, Pizarra, Documentos).
 */
export class HistoryStack<T> {
  private undoStack: T[] = [];
  private redoStack: T[] = [];

  constructor(private readonly maxEntries = 40) {}

  get canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  get canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  push(snapshot: T): void {
    this.undoStack.push(snapshot);
    if (this.undoStack.length > this.maxEntries) {
      this.undoStack.shift();
    }
    this.redoStack = [];
  }

  undo(current: T): T | null {
    const prev = this.undoStack.pop();
    if (prev === undefined) return null;
    this.redoStack.push(current);
    return prev;
  }

  redo(current: T): T | null {
    const next = this.redoStack.pop();
    if (next === undefined) return null;
    this.undoStack.push(current);
    return next;
  }

  restore(undoEntries: T[], redoEntries: T[]): void {
    this.undoStack = [...undoEntries];
    this.redoStack = [...redoEntries];
  }

  exportUndo(): T[] {
    return [...this.undoStack];
  }

  exportRedo(): T[] {
    return [...this.redoStack];
  }

  clear(): void {
    this.undoStack = [];
    this.redoStack = [];
  }
}
