import { ChangeDetectionStrategy, Component, Input, ViewEncapsulation } from '@angular/core';

/**
 * Layout compartido para vistas de autenticación (Login / Registro):
 * columna izquierda de marca + ilustración SVG y contenedor derecho de formulario.
 */
@Component({
  selector: 'app-auth-shell',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  styles: `
    .auth-shell-root .auth-field {
      display: flex;
      flex-direction: column;
      gap: 0.375rem;
    }
    .auth-shell-root .auth-label {
      font-size: 0.75rem;
      line-height: 1rem;
      font-weight: 500;
      color: var(--text);
    }
    .auth-shell-root .auth-input {
      height: 2.5rem;
      border: 1px solid var(--border);
      border-radius: 0.375rem;
      padding: 0 0.75rem;
      font-size: 0.875rem;
      background: var(--canvas);
      color: var(--text);
      outline: none;
      transition: border-color 150ms ease, box-shadow 150ms ease;
    }
    .auth-shell-root .auth-input::placeholder {
      color: var(--faint);
    }
    .auth-shell-root .auth-input:focus {
      border-color: var(--accent);
      box-shadow: 0 0 0 2px var(--accent-soft);
    }
    .auth-shell-root .auth-primary-btn {
      height: 2.5rem;
      width: 100%;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      border-radius: 0.375rem;
      background: var(--accent);
      color: #fff;
      font-size: 0.875rem;
      font-weight: 600;
      box-shadow: 0 1px 2px rgba(0, 0, 0, 0.05);
      transition: filter 150ms ease;
      cursor: pointer;
    }
    .auth-shell-root .auth-primary-btn:hover:not(:disabled) {
      filter: brightness(1.1);
    }
    .auth-shell-root .auth-primary-btn:disabled {
      opacity: 0.5;
      cursor: not-allowed;
    }
    .auth-shell-root .auth-secondary-btn {
      height: 2.5rem;
      width: 100%;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      border-radius: 0.375rem;
      border: 1px solid var(--border);
      background: var(--canvas);
      color: var(--text);
      font-size: 0.875rem;
      font-weight: 500;
      text-decoration: none;
      transition: background-color 150ms ease;
      cursor: pointer;
    }
    .auth-shell-root .auth-secondary-btn:hover:not(:disabled) {
      background: var(--soft);
    }
    .auth-shell-root .auth-secondary-btn:disabled {
      opacity: 0.5;
      cursor: not-allowed;
    }
    .auth-shell-root .auth-footer-link {
      margin-top: 1.75rem;
      padding-top: 1.5rem;
      border-top: 1px solid var(--border);
      display: flex;
      align-items: center;
      gap: 0.375rem;
      font-size: 0.75rem;
      color: var(--muted);
    }
  `,
  template: `
    <div class="auth-shell-root min-h-screen grid lg:grid-cols-[1.08fr_0.92fr] bg-[var(--canvas)] text-[var(--text)]">
      <section class="hidden lg:flex flex-col justify-between p-12 xl:p-16 border-r border-[var(--border)] bg-[var(--panel)]">
        <div class="flex items-center gap-3">
          <div class="w-8 h-8 rounded-md grid place-items-center text-white font-display font-semibold text-lg bg-[var(--accent)]">
            W
          </div>
          <span class="text-sm font-semibold tracking-tight text-[var(--text)]">Weave</span>
        </div>

        <div class="max-w-[34rem] my-auto py-10">
          <h1 class="font-display text-[2.75rem] leading-[1.12] tracking-[-0.02em] text-[var(--text)] font-semibold m-0 mb-5">
            {{ heroTitle }}
          </h1>
          <p class="text-[15px] leading-relaxed text-[var(--muted)] max-w-[44ch] m-0 mb-10">
            {{ heroDescription }}
          </p>

          <div class="border border-[var(--border)] bg-[var(--bg)] rounded-lg p-5 max-w-[26rem]" aria-hidden="true">
            <svg viewBox="0 0 360 124" class="w-full h-auto block" fill="none" xmlns="http://www.w3.org/2000/svg">
              <rect x="1" y="1" width="150" height="54" rx="6" stroke="var(--border-strong)" stroke-width="1.25" fill="var(--canvas)"/>
              <line x1="14" y1="20" x2="96" y2="20" stroke="var(--text)" stroke-width="2" stroke-linecap="round"/>
              <line x1="14" y1="33" x2="132" y2="33" stroke="var(--faint)" stroke-width="1.5" stroke-linecap="round"/>
              <line x1="14" y1="43" x2="108" y2="43" stroke="var(--faint)" stroke-width="1.5" stroke-linecap="round"/>

              <rect x="209" y="1" width="150" height="54" rx="6" stroke="var(--accent)" stroke-width="1.25" fill="var(--accent-soft)"/>
              <line x1="222" y1="19" x2="274" y2="19" stroke="var(--accent)" stroke-width="2" stroke-linecap="round"/>
              <line x1="222" y1="32" x2="338" y2="32" stroke="var(--muted)" stroke-width="1.5" stroke-linecap="round"/>
              <line x1="222" y1="43" x2="306" y2="43" stroke="var(--muted)" stroke-width="1.5" stroke-linecap="round"/>

              <rect x="86" y="75" width="188" height="48" rx="6" stroke="var(--border-strong)" stroke-width="1.25" fill="var(--canvas)"/>
              <line x1="100" y1="94" x2="164" y2="94" stroke="var(--text)" stroke-width="2" stroke-linecap="round"/>
              <line x1="100" y1="107" x2="256" y2="107" stroke="var(--faint)" stroke-width="1.5" stroke-linecap="round"/>

              <path d="M151 28 H209" stroke="var(--border-strong)" stroke-width="1.25" stroke-dasharray="3 3"/>
              <path d="M76 55 V99 H86" stroke="var(--border-strong)" stroke-width="1.25"/>
              <path d="M284 55 V99 H274" stroke="var(--accent)" stroke-width="1.25"/>
              <circle cx="151" cy="28" r="2.5" fill="var(--border-strong)"/>
              <circle cx="209" cy="28" r="2.5" fill="var(--accent)"/>
            </svg>
          </div>
        </div>

        <div class="text-xs text-[var(--faint)]">
          Weave — Connected Block Workspace
        </div>
      </section>

      <main class="flex flex-col justify-center bg-[var(--bg)] px-6 py-12 sm:px-12 lg:px-16">
        <div class="w-full max-w-[380px] mx-auto lg:mx-0">
          <div class="flex items-center gap-2.5 mb-8 lg:hidden">
            <div class="w-8 h-8 rounded-md grid place-items-center text-white font-display font-semibold text-lg bg-[var(--accent)]">
              W
            </div>
            <span class="text-sm font-semibold tracking-tight text-[var(--text)]">Weave</span>
          </div>

          <header class="mb-8">
            <h2 class="text-[1.875rem] leading-[1.2] font-display font-semibold text-[var(--text)] m-0 mb-2">
              {{ title }}
            </h2>
            <p class="text-sm text-[var(--muted)] m-0 leading-relaxed">
              {{ subtitle }}
            </p>
          </header>

          @if (errorMessage) {
            <div role="alert" class="bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 px-3.5 py-2.5 rounded-md text-xs mb-5 leading-relaxed">
              {{ errorMessage }}
            </div>
          }

          <ng-content></ng-content>
        </div>
      </main>
    </div>
  `,
})
export class AuthShellComponent {
  @Input() heroTitle = '';
  @Input() heroDescription = '';
  @Input() title = '';
  @Input() subtitle = '';
  @Input() errorMessage = '';
}
