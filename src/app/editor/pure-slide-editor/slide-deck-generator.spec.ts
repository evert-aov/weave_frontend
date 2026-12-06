import { describe, expect, it } from 'vitest';
import { generateDeckFromNote } from './slide-deck-generator';
import { Note } from '../../core/models/note.model';

describe('slide-deck-generator', () => {
  it('generates slides from a Word document preserving headings and cover', () => {
    const wordNote: Note = {
      _id: 'w1',
      userId: 'u1',
      title: 'Defensa de Tesis',
      lead: 'Resumen ejecutivo',
      space: 'Research',
      docType: 'doc',
      tags: [],
      blocks: [],
      docData: {
        pages: [
          {
            id: 'p1',
            html: '<h1>Introducción</h1><p>Contexto general del problema.</p><h2>Resultados</h2><p>Mejora del 25%.</p>',
          },
        ],
      },
    };

    const deck = generateDeckFromNote(wordNote, 'academic');
    expect(deck.format).toBe('weave-slides');
    expect(deck.theme).toBe('academic');
    expect(deck.slides.length).toBe(3);
    expect(deck.slides[0].elements.some((e) => e.text === 'Defensa de Tesis')).toBe(true);
    expect(deck.slides[1].elements.some((e) => e.text === 'Introducción')).toBe(true);
    expect(deck.slides[2].elements.some((e) => e.text === 'Resultados')).toBe(true);
  });

  it('generates summary slides from an Excel workbook', () => {
    const sheetNote: Note = {
      _id: 's1',
      userId: 'u1',
      title: 'Proyección',
      space: 'Finance',
      docType: 'sheet',
      tags: [],
      blocks: [],
      docData: {
        sheets: [{ name: 'Ingresos', data: { A1: { raw: 'Año' }, B1: { raw: '2026' } } }],
      },
    };

    const deck = generateDeckFromNote(sheetNote, 'modern');
    expect(deck.slides).toHaveLength(2);
    expect(deck.slides[1].elements.some((e) => e.text === 'Ingresos')).toBe(true);
  });
});
