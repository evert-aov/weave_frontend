import { Component, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { AuthService } from '../../core/services/auth.service';
import { I18nService } from '../../core/services/i18n.service';
import { LocalFileRegistryService } from '../../core/services/local-file-registry.service';
import { WorkspaceActionsService } from '../../core/services/workspace-actions.service';

/**
 * Vista de Inicio de Sesión de Weave.
 */
@Component({
  selector: 'app-login',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink],
  templateUrl: './login.component.html',
})
export class LoginComponent {
  private readonly authService = inject(AuthService);
  private readonly router = inject(Router);
  private readonly localFiles = inject(LocalFileRegistryService);
  private readonly actions = inject(WorkspaceActionsService);
  readonly i18n = inject(I18nService);
  readonly isTauri = this.localFiles.isTauri();

  email = '';
  password = '';
  readonly isLoading = signal<boolean>(false);
  readonly errorMessage = signal<string>('');

  constructor() {
    if (this.isTauri) {
      this.actions.initTauriFileOpenListener();
    }
  }

  onSubmit(): void {
    if (!this.email || !this.password) return;
    this.isLoading.set(true);
    this.errorMessage.set('');

    this.authService.login({ email: this.email, password: this.password }).subscribe({
      next: () => {
        this.isLoading.set(false);
      },
      error: (err) => {
        this.isLoading.set(false);
        this.errorMessage.set(
          err.error?.message || 'Invalid email or password. Please try again.',
        );
      },
    });
  }

  async onOpenLocalFile(): Promise<void> {
    if (this.isLoading()) return;
    this.isLoading.set(true);
    this.errorMessage.set('');
    try {
      const opened = await this.actions.openLocalOfficeWithoutLogin();
      if (opened) {
        await this.router.navigate(['/']);
      }
    } catch {
      this.errorMessage.set(
        this.i18n.currentLang() === 'es'
          ? 'No se pudo abrir el archivo local.'
          : 'Could not open local file.',
      );
    } finally {
      this.isLoading.set(false);
    }
  }
}
