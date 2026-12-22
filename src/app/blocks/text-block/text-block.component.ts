import {
  ChangeDetectionStrategy,
  Component,
  ViewChild,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { applyHtmlText, domTextFields } from '../../core/utils/ai-edit-text';
import { markdownHtml } from '../../shared/markdown/markdown-document';
import { PureDocEditorComponent } from '../../editor/pure-doc-editor/pure-doc-editor.component';
import { EmbeddedEditorBlockBase } from '../shared/embedded-editor-block.base';

@Component({
  selector: 'app-text-block',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule, PureDocEditorComponent],
  templateUrl: './text-block.component.html',
  styleUrls: ['./text-block.component.css'],
})
export class TextBlockComponent extends EmbeddedEditorBlockBase {
  @ViewChild(PureDocEditorComponent) wordEditor?: PureDocEditorComponent;

  constructor() {
    super('doc', 'word-block');
    this.externalContent.set({ html: '<p></p>' });
  }

  onWordContentChange(content: Record<string, any>): void {
    this.notesService.updateBlockContent(this.block.id, content, this.ownerNoteId);
  }

  protected syncFromBlock(): void {
    this.syntheticNote.set(this.createSyntheticNote());
    const content = this.block?.content || {};
    if (content['docData']) {
      this.externalContent.set(content);
      return;
    }
    const html =
      content['format'] === 'markdown' && typeof content['markdown'] === 'string'
        ? markdownHtml(content['markdown']) || '<p></p>'
        : typeof content['html'] === 'string' && content['html'].trim()
          ? content['html']
          : '<p></p>';
    this.externalContent.set({ ...content, html });
  }

  protected registerAi(): void {
    this.unregisterAi?.();
    this.unregisterAi = this.aiDocuments.register({
      owner: () => this.ownerNoteId,
      fields: () => {
        if (typeof document === 'undefined') return [];
        const html = this.currentHtml();
        const host = document.createElement('div');
        host.innerHTML = html;
        return domTextFields(host, `block:${this.block.id}`);
      },
      apply: (values) => {
        const nextHtml = applyHtmlText(this.currentHtml(), `block:${this.block.id}`, values);
        const currentContent = this.block?.content || {};
        const docData = currentContent['docData']
          ? {
              ...currentContent['docData'],
              pages: [{ id: currentContent['docData']?.pages?.[0]?.id || 'page-1', html: nextHtml }],
            }
          : undefined;
        const nextPayload = docData
          ? { format: 'word-canvas', html: nextHtml, docData }
          : { format: 'word-canvas', html: nextHtml };
        this.externalContent.set(nextPayload);
        this.notesService.updateBlockContent(this.block.id, nextPayload, this.ownerNoteId);
      },
    });
  }

  private currentHtml(): string {
    const pages = this.wordEditor?.pages?.();
    if (pages?.length) {
      return pages.map((p) => p.html || '').join('\n');
    }
    const ext = this.externalContent();
    return typeof ext?.['html'] === 'string' ? ext['html'] : '<p></p>';
  }
}
