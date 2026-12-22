import { Directive, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import type { Observable } from 'rxjs';
import { AuthService } from '../../core/services/auth.service';
import { I18nService } from '../../core/services/i18n.service';
import type { AuthResponse } from '../../core/models/user.model';

/**
 * Base compartida para formularios de Login y Registro.
 */
@Directive()
export abstract class AuthFormBase {
  protected readonly authService = inject(AuthService);
  protected readonly router = inject(Router);
  readonly i18n = inject(I18nService);

  email = '';
  password = '';
  readonly isLoading = signal<boolean>(false);
  readonly errorMessage = signal<string>('');

  protected submitAuth(request$: Observable<AuthResponse>, fallbackError: string): void {
    this.isLoading.set(true);
    this.errorMessage.set('');
    request$.subscribe({
      next: () => {
        this.isLoading.set(false);
      },
      error: (err) => {
        this.isLoading.set(false);
        this.errorMessage.set(err?.error?.message || fallbackError);
      },
    });
  }
}
