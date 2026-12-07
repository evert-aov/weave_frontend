import { describe, expect, it } from 'vitest';
import type { Block } from '../../../core/models/block.model';
import {
  findBlockDocumentMatches,
  replaceInBlockContent,
} from './block-document-search';

describe('block-document-search', () => {
  const sampleBlocks: Block[] = [
    {
      id: 'b1',
      type: 'text',
      order: 0,
      content: { html: '<p>Hola <b>Juan</b>, revisa el informe de Juan.</p>' },
    },
    {
      id: 'b2',
      type: 'code',
      order: 1,
      content: { language: 'python', code: 'author = "Juan"\nprint(author)' },
    },
    {
      id: 'b3',
      type: 'latex',
      order: 2,
      content: { formula: '\\text{Autor: Juan}' },
    },
  ];

  it('finds matches across text, code, and latex blocks with case and whole-word options', () => {
    const all = findBlockDocumentMatches(sampleBlocks, 'juan', false, false);
    expect(all).toHaveLength(4);
    expect(all.map((m) => m.blockId)).toEqual(['b1', 'b1', 'b2', 'b3']);

    const caseSensitive = findBlockDocumentMatches(sampleBlocks, 'juan', true, false);
    expect(caseSensitive).toHaveLength(0);
  });

  it('replaces matches cleanly inside text HTML nodes and code blocks without corrupting markup', () => {
    const res1 = replaceInBlockContent(sampleBlocks[0], 'Juan', 'Carlos', false, true, false);
    expect(res1.count).toBe(1);
    expect(res1.patch?.['html']).toContain('<b>Carlos</b>');
    expect(res1.patch?.['html']).toContain('informe de Juan');

    const resAll = replaceInBlockContent(sampleBlocks[0], 'Juan', 'Carlos', false, true, true);
    expect(resAll.count).toBe(2);
    expect(resAll.patch?.['html']).toBe('<p>Hola <b>Carlos</b>, revisa el informe de Carlos.</p>');

    const resCode = replaceInBlockContent(sampleBlocks[1], 'Juan', 'Carlos', true, true, true);
    expect(resCode.count).toBe(1);
    expect(resCode.patch?.['code']).toBe('author = "Carlos"\nprint(author)');
  });

  it('searches across Word Canvas docData pages and Excel Canvas multi-sheet grids', () => {
    const hybridBlocks: Block[] = [
      {
        id: 'w1',
        type: 'text',
        order: 0,
        content: {
          format: 'word-canvas',
          html: '',
          docData: { v: 3, pages: [{ id: 'p1', html: '<p>Documento híbrido Word Canvas</p>' }] },
        },
      },
      {
        id: 's1',
        type: 'sheet',
        order: 1,
        content: {
          format: 'excel-canvas',
          sheets: [{ id: 'sh1', name: 'Hoja1', data: { A1: { raw: '=1+1', v: 'Presupuesto híbrido' } } }],
        },
      },
    ];
    const matches = findBlockDocumentMatches(hybridBlocks, 'híbrido', false, false);
    expect(matches.map((m) => m.blockId)).toEqual(['w1', 's1']);

    const rep = replaceInBlockContent(hybridBlocks[0], 'híbrido', 'modular', false, true, true);
    expect(rep.count).toBe(1);
    expect(rep.patch?.['html']).toContain('Documento modular Word Canvas');
  });
});
