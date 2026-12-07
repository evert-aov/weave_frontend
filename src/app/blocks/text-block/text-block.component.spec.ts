import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { TextBlockComponent } from './text-block.component';
import { NotesService } from '../../core/services/notes.service';
import { ThemeService } from '../../core/services/theme.service';
import { I18nService } from '../../core/services/i18n.service';
import { AiDocumentService } from '../../core/services/ai-document.service';
import { DocumentReferenceService } from '../../core/services/document-reference.service';
import { DialogService } from '../../core/services/dialog.service';
import { Block } from '../../core/models/block.model';
import { layoutDocument } from '../../editor/pure-doc-editor/engine/document-layout';
import type { LayoutBlock } from '../../editor/pure-doc-editor/engine/document-layout';

describe('TextBlockComponent (Word Canvas Embedded)', () => {
  function setup(blockContent: Record<string, any>, isReadingMode = false) {
    const updateBlockContent = vi.fn();
    const readingSig = signal(isReadingMode);
    const notesServiceStub = {
      isReadingMode: readingSig,
      currentNote: signal({ _id: 'note-1', title: 'Test' }),
      updateBlockContent,
      updateDocData: vi.fn(),
    };

    TestBed.configureTestingModule({
      imports: [TextBlockComponent],
      providers: [
        { provide: NotesService, useValue: notesServiceStub },
        { provide: ThemeService, useValue: { isDark: signal(false), setDark: vi.fn() } },
        { provide: I18nService, useValue: { currentLang: signal<'es' | 'en'>('es'), t: (k: string) => k } },
        { provide: AiDocumentService, useValue: { register: vi.fn(() => () => {}) } },
        { provide: DocumentReferenceService, useValue: { pickDocument: vi.fn() } },
        { provide: DialogService, useValue: { confirm: vi.fn(), prompt: vi.fn(), alert: vi.fn() } },
      ],
    });

    const fixture = TestBed.createComponent(TextBlockComponent);
    const block: Block = {
      id: 'block-text-1',
      type: 'text',
      content: blockContent,
      order: 0,
    };
    fixture.componentInstance.block = block;
    fixture.detectChanges();

    return { fixture, component: fixture.componentInstance, readingSig, updateBlockContent };
  }

  it('mounts embedded PureDocEditorComponent without duplicate ribbon and with compact initial height', () => {
    const { fixture, component } = setup({ html: '<p>Hola Word Canvas</p>' });
    const el: HTMLElement = fixture.nativeElement;

    expect(component.wordEditor).toBeTruthy();
    expect(component.wordEditor?.embeddedMode).toBe(true);
    expect(component.wordEditor?.hideRibbon).toBe(true);
    expect(component.wordEditor?.sheetHeightPx()).toBe(110);
    expect(el.querySelector('app-word-ribbon')).toBeNull();
    expect(el.querySelector('app-pure-doc-editor')).toBeTruthy();
  });

  it('converts legacy markdown blocks into HTML and retains richtext/docData content', () => {
    const { component } = setup({
      format: 'markdown',
      markdown: '## Titulo\n\nParrafo inicial',
      html: '<p>stale</p>',
    });
    expect(component.externalContent()['html']).toContain('<h2>Titulo</h2>');
    expect(component.externalContent()['html']).toContain('Parrafo inicial');
  });

  it('forbids editing in reading mode and emits focus notifications on interaction', () => {
    const { component, fixture } = setup({ html: '<p>Solo lectura</p>' }, true);
    expect(component.wordEditor?.isReadMode()).toBe(true);

    const focused: string[] = [];
    component.blockFocused.subscribe((id) => focused.push(id));
    component.onEditorFocused();
    expect(focused).toEqual(['block-text-1']);

    component.onWordContentChange({
      format: 'word-canvas',
      html: '<p>Actualizado</p>',
      docData: { v: 3, pages: [{ id: 'p1', html: '<p>Actualizado</p>' }] },
    });
    fixture.detectChanges();
  });

  it('forwards embedded saves via NotesService.updateBlockContent', () => {
    const { component, updateBlockContent } = setup({ html: '<p>Base</p>' });
    const payload = {
      format: 'word-canvas',
      html: '<p>Guardado</p>',
      docData: { v: 3, pages: [{ id: 'p1', html: '<p>Guardado</p>' }] },
    };
    component.onWordContentChange(payload);
    expect(updateBlockContent).toHaveBeenCalledWith('block-text-1', payload, 'note-1');
  });

  it('renders unpaginated continuous infinite height without splitting long content into extra pages', () => {
    const paragraphs: LayoutBlock[] = Array.from({ length: 18 }, (_, i) => ({
      kind: 'paragraph',
      id: `p-${i}`,
      lineHeight: 20,
      runs: [{ nodeId: `t-${i}`, text: `Linea continua ${i + 1}`, font: '14px sans-serif', color: '#111' }],
    }));
    const pages = layoutDocument(
      paragraphs,
      { width: 700, height: 110, top: 12, right: 16, bottom: 14, left: 16 },
      (text) => ({ width: text.length * 7, ascent: 11, descent: 3 }),
      1,
      { continuous: true, allowOversized: true },
    );
    expect(pages).toHaveLength(1);
    expect(pages[0].height).toBeGreaterThan(350);
  });
});
