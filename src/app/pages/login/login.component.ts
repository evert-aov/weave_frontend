import { Component, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { LocalFileRegistryService } from '../../core/services/local-file-registry.service';
import { WorkspaceActionsService } from '../../core/services/workspace-actions.service';
import { AuthShellComponent } from '../auth/auth-shell.component';
import { AuthFormBase } from '../auth/auth-form.base';

/**
 * Vista de Inicio de Sesión de Weave.
 */
@Component({
  selector: 'app-login',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, AuthShellComponent],
  templateUrl: './login.component.html',
})
export class LoginComponent extends AuthFormBase {
  private readonly localFiles = inject(LocalFileRegistryService);
  private readonly actions = inject(WorkspaceActionsService);
  readonly isTauri = this.localFiles.isTauri();

  constructor() {
    super();
    if (this.isTauri) {
      this.actions.initTauriFileOpenListener();
    }
  }

  onSubmit(): void {
    if (!this.email || !this.password) return;
    this.submitAuth(
      this.authService.login({ email: this.email, password: this.password }),
      'Invalid email or password. Please try again.',
    );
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
