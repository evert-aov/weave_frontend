import * as Y from 'yjs';
import { describe, expect, it } from 'vitest';
import type { Sheet } from '../../editor/pure-sheet-editor/models/excel.model';
import { SheetYjsAdapter } from './sheet-yjs-adapter';

function connectPair(a: Y.Doc, b: Y.Doc): void {
  a.on('update', (update, origin) => {
    if (origin !== 'pair') Y.applyUpdate(b, update, 'pair');
  });
  b.on('update', (update, origin) => {
    if (origin !== 'pair') Y.applyUpdate(a, update, 'pair');
  });
}

describe('SheetYjsAdapter', () => {
  it('stores cells sparsely by rowId:colId and inserts a row at index 0 without rewriting any cell key', () => {
    const d1 = new Y.Doc();
    const d2 = new Y.Doc();
    connectPair(d1, d2);

    const a1 = new SheetYjsAdapter(undefined, {}, d1);
    const a2 = new SheetYjsAdapter(undefined, {}, d2);

    const initial: Sheet[] = [
      {
        id: 'sheet-1',
        name: 'Hoja1',
        type: 'grid',
        data: {
          A1: { raw: 'Nombre' },
          B1: { raw: 'Total' },
          A2: { raw: 'Ana' },
          B2: { raw: '42' },
        },
      },
    ];

    a1.seedFromWorkbook(initial);

    const ySheet = a1.sheetsMap.get('sheet-1')!;
    const cells = ySheet.get('cells') as Y.Map<unknown>;
    const keysBefore = Array.from(cells.keys()).sort();

    // Ninguna clave debe ser "A1", "B1", etc.
    expect(keysBefore.every((k) => /^r_[a-z0-9]+:c_[a-z0-9]+$/.test(k))).toBe(true);
    expect(keysBefore.length).toBe(4);

    // Escuchar eventos en cells: insertar fila al principio NO debe mutar cells
    let cellEventsCount = 0;
    cells.observe(() => {
      cellEventsCount++;
    });

    a1.insertRows('sheet-1', 0, 1);

    expect(cellEventsCount).toBe(0);
    expect(Array.from(cells.keys()).sort()).toEqual(keysBefore);

    // En el peer remoto, las filas se desplazaron a A2/B2 y A3/B3 automáticamente
    const remoteSheets = a2.readSheets();
    expect(remoteSheets[0].data['A1']).toBeUndefined();
    expect(remoteSheets[0].data['A2']?.raw).toBe('Nombre');
    expect(remoteSheets[0].data['B2']?.raw).toBe('Total');
    expect(remoteSheets[0].data['A3']?.raw).toBe('Ana');
    expect(remoteSheets[0].data['B3']?.raw).toBe('42');

    a1.destroy();
    a2.destroy();
  });
});
