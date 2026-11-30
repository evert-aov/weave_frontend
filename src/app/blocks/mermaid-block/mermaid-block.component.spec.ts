import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MermaidBlockComponent } from './mermaid-block.component';
import { Block } from '../../core/models/block.model';
import { NotesService } from '../../core/services/notes.service';
import { AiDocumentService } from '../../core/services/ai-document.service';
import { ThemeService } from '../../core/services/theme.service';
import { signal } from '@angular/core';

describe('MermaidBlockComponent (motor SVG nativo)', () => {
  let fixture: ComponentFixture<MermaidBlockComponent> | undefined;
  const darkSignal = signal(false);

  const sampleBlock = (chart: string): Block => ({
    id: 'diag-1',
    type: 'mermaid',
    order: 0,
    content: { chart },
  });

  beforeEach(() => {
    darkSignal.set(false);
    TestBed.configureTestingModule({
      imports: [MermaidBlockComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        {
          provide: ThemeService,
          useValue: { isDark: darkSignal },
        },
        {
          provide: NotesService,
          useValue: {
            isReadingMode: signal(false),
            currentNote: signal({ _id: 'note-1', userId: 'u1', title: 'T', space: 'S', docType: 'block', tags: [], blocks: [] }),
            updateBlockContent: () => {},
          },
        },
      ],
    });
  });

  afterEach(() => {
    fixture?.destroy();
  });

  it('renderiza un árbol SVG nativo dentro de .svg-container sin depender de mermaid externo', () => {
    fixture = TestBed.createComponent(MermaidBlockComponent);
    fixture.componentRef.setInput('block', sampleBlock('graph TD\n  Raiz[Inicio] --> H1[Rama A]\n  Raiz --> H2[Rama B]'));
    fixture.detectChanges();

    const svg = fixture.nativeElement.querySelector('.svg-container svg') as SVGElement | null;
    expect(svg).not.toBeNull();
    expect(svg?.textContent).toContain('Inicio');
    expect(svg?.textContent).toContain('Rama A');
    expect(svg?.textContent).toContain('Rama B');
  });

  it('muestra caja de error controlada cuando la sintaxis del diagrama es inválida', () => {
    fixture = TestBed.createComponent(MermaidBlockComponent);
    fixture.componentRef.setInput('block', sampleBlock('graph TD\n  A -->'));
    fixture.detectChanges();

    const errorBox = fixture.nativeElement.querySelector('.mermaid-error-box');
    expect(errorBox).not.toBeNull();
    expect(fixture.nativeElement.querySelector('.svg-container svg')).toBeNull();
  });

  it('actualiza el diagrama al aplicar cambios desde AiDocumentService', () => {
    fixture = TestBed.createComponent(MermaidBlockComponent);
    fixture.componentRef.setInput('block', sampleBlock('graph TD\n  A --> B'));
    fixture.detectChanges();

    const aiDocs = TestBed.inject(AiDocumentService);
    const snapshot = aiDocs.capture();
    expect(snapshot.targets.some((t) => t.id === 'mermaid:diag-1')).toBe(true);

    aiDocs.apply(snapshot, [
      { target: 'mermaid:diag-1', before: 'graph TD\n  A --> B', after: 'graph LR\n  X[Nuevo] --> Y[Árbol]' },
    ]);
    fixture.detectChanges();

    const svg = fixture.nativeElement.querySelector('.svg-container svg');
    expect(svg?.textContent).toContain('Nuevo');
    expect(svg?.textContent).toContain('Árbol');
  });
});
