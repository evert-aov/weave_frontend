import { Component } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { AuthShellComponent } from '../auth/auth-shell.component';
import { AuthFormBase } from '../auth/auth-form.base';

/**
 * Vista de Registro de Nuevos Usuarios de Weave.
 */
@Component({
  selector: 'app-register',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, AuthShellComponent],
  templateUrl: './register.component.html',
})
export class RegisterComponent extends AuthFormBase {
  name = '';

  onSubmit(): void {
    if (!this.name || !this.email || !this.password) return;
    this.submitAuth(
      this.authService.register({ name: this.name, email: this.email, password: this.password }),
      'Registration failed. Please try again.',
    );
  }
}
