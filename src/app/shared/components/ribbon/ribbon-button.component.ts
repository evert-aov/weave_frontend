import { ChangeDetectionStrategy, Component, EventEmitter, Input, Output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { IconComponent, IconName } from '../icon/icon.component';

/**
 * Botón reutilizable para toolbars tipo Ribbon (`vertical`, `compact` o `fmt`).
 */
@Component({
  selector: 'app-ribbon-button',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule, IconComponent],
  template: `
    <button
      type="button"
      [class.btn-vertical]="variant === 'vertical'"
      [class.btn-compact]="variant === 'compact'"
      [class.btn-fmt]="variant === 'fmt'"
      [class.active]="active"
      [disabled]="disabled"
      [title]="title || label"
      (click)="pressed.emit($event)"
    >
      @if (icon) {
        <app-icon [name]="icon" [size]="iconSize" [class]="iconClass" />
      }
      @if (label) {
        <span [class.btn-label]="variant === 'vertical'">{{ label }}</span>
      }
      <ng-content></ng-content>
    </button>
  `,
})
export class RibbonButtonComponent {
  @Input() variant: 'vertical' | 'compact' | 'fmt' = 'vertical';
  @Input() icon?: IconName;
  @Input() iconClass = '';
  @Input() label = '';
  @Input() title = '';
  @Input() active = false;
  @Input() disabled = false;
  @Output() pressed = new EventEmitter<MouseEvent>();

  get iconSize(): number {
    return this.variant === 'vertical' ? 18 : 14;
  }
}
