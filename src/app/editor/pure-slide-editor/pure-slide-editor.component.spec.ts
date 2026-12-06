import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { PureSlideEditorComponent } from './pure-slide-editor.component';
import { Note } from '../../core/models/note.model';

describe('PureSlideEditorComponent', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [PureSlideEditorComponent],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
  });

  it('adds slides, elements, switches themes and keeps legacy PPTX safe until converted', () => {
    const fixture = TestBed.createComponent(PureSlideEditorComponent);
    const component = fixture.componentInstance;
    const nativeNote: Note = {
      _id: 'sl1',
      userId: 'u1',
      title: 'Pitch Deck',
      space: 'Product',
      docType: 'slide',
      tags: [],
      blocks: [],
      docData: null,
    };

    fixture.componentRef.setInput('note', nativeNote);
    fixture.detectChanges();

    expect(component.deck().slides).toHaveLength(1);
    component.addSlide();
    expect(component.deck().slides).toHaveLength(2);
    component.addElement('rect');
    expect(component.activeSlide()?.elements.some((e) => e.kind === 'rect')).toBe(true);
    component.setTheme('slate');
    expect(component.deck().theme).toBe('slate');

    fixture.componentRef.setInput('note', {
      ...nativeNote,
      docData: { format: 'pptx', base64: 'AAA=' },
    });
    fixture.detectChanges();
    expect(component.isLegacyPptx()).toBe(true);
    component.convertLegacyPptx();
    expect(component.isLegacyPptx()).toBe(false);
    expect(component.deck().format).toBe('weave-slides');
  });
});
