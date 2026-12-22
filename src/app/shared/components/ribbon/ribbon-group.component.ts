import { ChangeDetectionStrategy, Component, Input } from '@angular/core';

/**
 * Contenedor estructural reutilizable para grupos de herramientas en cualquier Ribbon (Word, Excel, PDF).
 */
@Component({
  selector: 'app-ribbon-group',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="weave-ribbon-group">
      <div class="weave-control-row">
        <ng-content></ng-content>
      </div>
      @if (label) {
        <span class="weave-group-label">{{ label }}</span>
      }
    </div>
  `,
  styles: `
    :host {
      display: flex;
      height: 100%;
      flex-shrink: 0;
    }
  `,
})
export class RibbonGroupComponent {
  @Input() label = '';
}
