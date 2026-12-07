import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { SheetBlockComponent } from './sheet-block.component';
import { NotesService } from '../../core/services/notes.service';
import { ThemeService } from '../../core/services/theme.service';
import { I18nService } from '../../core/services/i18n.service';
import { AiDocumentService } from '../../core/services/ai-document.service';
import { AiService } from '../../core/services/ai.service';
import { Block } from '../../core/models/block.model';

describe('SheetBlockComponent (Embedded PureSheetEditor)', () => {
  function setup(blockContent: Record<string, any> = {}, isDark = false, isReadingMode = false) {
    const updateBlockContent = vi.fn();
    const isDarkSig = signal(isDark);
    const readingSig = signal(isReadingMode);
    const notesServiceStub = {
      isReadingMode: readingSig,
      documentZoom: signal(1),
      currentNote: signal({ _id: 'note-1', title: 'Test' }),
      updateBlockContent,
      updateDocData: vi.fn(),
    };

    TestBed.configureTestingModule({
      imports: [SheetBlockComponent],
      providers: [
        { provide: NotesService, useValue: notesServiceStub },
        { provide: ThemeService, useValue: { isDark: isDarkSig } },
        { provide: I18nService, useValue: { currentLang: signal<'es' | 'en'>('es'), t: (k: string) => k } },
        { provide: AiDocumentService, useValue: { register: vi.fn(() => () => {}) } },
        { provide: AiService, useValue: { busy: signal(false) } },
      ],
    });

    const fixture = TestBed.createComponent(SheetBlockComponent);
    const block: Block = {
      id: 'block-sheet-1',
      type: 'sheet',
      content: blockContent,
      order: 0,
    };
    fixture.componentInstance.block = block;
    fixture.componentInstance.active = true;
    fixture.detectChanges();

    return { fixture, component: fixture.componentInstance, isDarkSig, readingSig, updateBlockContent };
  }

  it('mounts embedded PureSheetEditorComponent without duplicate ribbon and initializes starter grid', () => {
    const { fixture, component } = setup({});
    const el: HTMLElement = fixture.nativeElement;

    expect(component.sheetEditor).toBeTruthy();
    expect(component.sheetEditor?.embeddedMode).toBe(true);
    expect(component.sheetEditor?.hideRibbon).toBe(true);
    expect(el.querySelector('app-excel-ribbon')).toBeNull();
    expect(el.querySelector('app-pure-sheet-editor')).toBeTruthy();
    expect(component.sheetEditor?.sheets.length).toBeGreaterThanOrEqual(1);
    expect(component.sheetEditor?.activeSheet.data['D4']?.raw).toBe('=SUMA(D2:D3)');
  });

  it('loads multi-sheet Excel Canvas payloads and forwards edits through updateBlockContent', () => {
    const { component, updateBlockContent } = setup({
      format: 'excel-canvas',
      activeSheetId: 's2',
      sheets: [
        { id: 's1', name: 'Resumen', type: 'grid', data: { A1: { raw: 'Hola' } } },
        { id: 's2', name: 'Detalle', type: 'grid', data: { B2: { raw: '99' } } },
      ],
    });

    expect(component.sheetEditor?.sheets).toHaveLength(2);
    expect(component.sheetEditor?.activeSheetId).toBe('s2');
    expect(component.sheetEditor?.activeSheet.data['B2']?.raw).toBe('99');

    component.onSheetContentChange({
      format: 'excel-canvas',
      activeSheetId: 's2',
      sheets: component.sheetEditor!.sheets,
      data: component.sheetEditor!.sheets[0].data,
    });
    expect(updateBlockContent).toHaveBeenCalledWith(
      'block-sheet-1',
      expect.objectContaining({ format: 'excel-canvas', activeSheetId: 's2' }),
      'note-1',
    );
  });

  it('propagates readOnly flag in reading mode and emits focus notifications', () => {
    const { fixture, component, updateBlockContent } = setup({}, false, true);
    expect(component.sheetEditor?.readOnly).toBe(true);
    expect(fixture.nativeElement.querySelector('.block-vresize-handle')).toBeNull();

    const focused: string[] = [];
    component.blockFocused.subscribe((id) => focused.push(id));
    component.onEditorFocused();
    expect(focused).toEqual(['block-sheet-1']);

    component.onHeightCommit(620);
    expect(component.heightPx()).toBe(620);
    expect(updateBlockContent).toHaveBeenCalledWith(
      'block-sheet-1',
      expect.objectContaining({ heightPx: 620 }),
      'note-1',
    );
  });
});
