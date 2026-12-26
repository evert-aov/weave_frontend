import { ChangeDetectionStrategy, Component, EventEmitter, Input, Output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { IconComponent } from '../icon/icon.component';

export interface RibbonTabItem<T extends string = string> {
  id: T;
  label: string;
  dot?: boolean;
}

/**
 * Contenedor HTML unificado para cualquier Ribbon (pestañas, acciones derechas, colapsar y pill de herramientas).
 */
@Component({
  selector: 'app-ribbon-shell',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule, IconComponent],
  template: `
    <header class="wrs-root" [class.dark-mode]="darkMode">
      <div class="wrs-nav">
        <div class="wrs-tabs" role="tablist">
          @for (tab of tabs; track tab.id) {
            <button
              type="button"
              role="tab"
              class="wrs-tab"
              [class.active]="activeTab === tab.id"
              [attr.aria-selected]="activeTab === tab.id"
              (mousedown)="$event.preventDefault()"
              (click)="tabChange.emit(tab.id)"
            >
              {{ tab.label }}
              @if (tab.dot) {
                <span class="wrs-tab-dot"></span>
              }
            </button>
          }
        </div>
        <div class="wrs-actions">
          <ng-content select="[ribbonActions]"></ng-content>
          @if (collapsible) {
            <button
              type="button"
              class="wrs-collapse-btn"
              (click)="collapsedChange.emit(!collapsed)"
              [attr.aria-expanded]="!collapsed"
              [title]="collapsed ? 'Expandir' : 'Contraer'"
            >
              <app-icon [name]="collapsed ? 'down' : 'up'" [size]="14" />
            </button>
          }
        </div>
      </div>

      @if (!collapsed && !tabsOnly) {
        <div class="ribbon-pill-container wrs-pill" [class.wrs-overflow-visible]="overflowVisible">
          <ng-content></ng-content>
        </div>
      }
    </header>
  `,
  styles: `
    :host {
      display: block;
      width: 100%;
    }
    .wrs-root {
      display: flex;
      flex-direction: column;
      gap: 6px;
      padding: 6px 12px 8px;
      background: var(--ribbon-surface);
      border-bottom: 1px solid var(--ribbon-border);
    }
    .wrs-nav {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      min-height: 28px;
    }
    .wrs-tabs {
      display: flex;
      align-items: center;
      gap: 18px;
      min-width: 0;
      overflow-x: auto;
      scrollbar-width: thin;
    }
    .wrs-tab {
      position: relative;
      flex-shrink: 0;
      padding: 4px 2px 6px;
      border: 0;
      background: transparent;
      color: var(--ribbon-muted);
      font-size: 13px;
      font-weight: 500;
      cursor: pointer;
      white-space: nowrap;
      transition: color 120ms ease;
    }
    .wrs-tab:hover,
    .wrs-tab.active {
      color: var(--ribbon-text);
    }
    .wrs-tab.active {
      font-weight: 600;
    }
    .wrs-tab.active::after {
      content: '';
      position: absolute;
      left: 0;
      right: 0;
      bottom: 0;
      height: 2.5px;
      border-radius: 99px;
      background: var(--accent);
    }
    .wrs-tab-dot {
      display: inline-block;
      width: 6px;
      height: 6px;
      margin-left: 4px;
      border-radius: 999px;
      background: var(--accent);
      vertical-align: middle;
    }
    .wrs-pill.wrs-overflow-visible {
      overflow: visible;
    }
    .wrs-actions {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-shrink: 0;
    }
    .wrs-collapse-btn {
      width: 26px;
      height: 26px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      border: 1px solid transparent;
      border-radius: var(--ribbon-btn-radius);
      background: transparent;
      color: var(--ribbon-muted);
      cursor: pointer;
    }
    .wrs-collapse-btn:hover {
      background: var(--ribbon-hover);
      color: var(--ribbon-text);
    }
    .wrs-pill {
      display: flex;
      align-items: center;
      flex-wrap: nowrap;
      gap: 4px;
      padding: 6px 12px;
      min-height: 82px;
      overflow-x: auto;
      overflow-y: hidden;
      scrollbar-width: thin;
    }
  `,
})
export class RibbonShellComponent<T extends string = string> {
  @Input() tabs: readonly RibbonTabItem<T>[] = [];
  @Input() activeTab: T | string = '';
  @Input() collapsed = false;
  @Input() collapsible = true;
  @Input() overflowVisible = false;
  @Input() tabsOnly = false;
  @Input() darkMode = false;

  @Output() tabChange = new EventEmitter<T>();
  @Output() collapsedChange = new EventEmitter<boolean>();
}
