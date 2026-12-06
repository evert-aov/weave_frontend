import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { JsonExportStrategy } from './json-export.strategy';
import { Note } from '../../core/models/note.model';

describe('JsonExportStrategy', () => {
  let strategy: JsonExportStrategy;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [JsonExportStrategy] });
    strategy = TestBed.inject(JsonExportStrategy);
  });

  it('exports a clean JSON payload with weave-note-json format', async () => {
    const note: Note = {
      _id: 'n1',
      userId: 'u1',
      title: 'Tesis/Borrador',
      lead: 'Resumen',
      space: 'Research',
      docType: 'block',
      tags: ['apa'],
      isFavorite: true,
      status: 'review',
      blocks: [{ id: 'b1', type: 'text', order: 0, content: { html: '<p>Hola</p>' } }],
    };

    const createUrlSpy = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock-url');
    const revokeUrlSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    try {
      await strategy.export(note);
      expect(createUrlSpy).toHaveBeenCalledTimes(1);
      const blob = createUrlSpy.mock.calls[0][0] as Blob;
      const text = await blob.text();
      const parsed = JSON.parse(text);
      expect(parsed.format).toBe('weave-note-json');
      expect(parsed.note.title).toBe('Tesis/Borrador');
      expect(parsed.note.isFavorite).toBe(true);
      expect(parsed.note.status).toBe('review');
      expect(clickSpy).toHaveBeenCalledTimes(1);
      expect(revokeUrlSpy).toHaveBeenCalledWith('blob:mock-url');
    } finally {
      createUrlSpy.mockRestore();
      revokeUrlSpy.mockRestore();
      clickSpy.mockRestore();
    }
  });
});
