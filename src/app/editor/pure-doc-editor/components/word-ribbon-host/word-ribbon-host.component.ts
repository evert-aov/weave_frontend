import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import type { PureDocEditorComponent } from '../../pure-doc-editor.component';
import { WordRibbonComponent } from '../word-ribbon/word-ribbon.component';

@Component({
  selector: 'app-word-ribbon-host',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [WordRibbonComponent],
  templateUrl: './word-ribbon-host.component.html',
  styleUrl: './word-ribbon-host.component.css',
})
export class WordRibbonHostComponent {
  readonly editor = input.required<PureDocEditorComponent>();
}
