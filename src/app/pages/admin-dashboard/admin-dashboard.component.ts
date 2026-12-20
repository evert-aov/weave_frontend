import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { AuthService } from '../../core/services/auth.service';
import { I18nService } from '../../core/services/i18n.service';
import { IconComponent } from '../../shared/components/icon/icon.component';
import type { AdminDashboardData, AdminUserItem } from '../../core/models/user.model';

@Component({
  selector: 'app-admin-dashboard',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule, FormsModule, IconComponent],
  templateUrl: './admin-dashboard.component.html',
  styleUrl: './admin-dashboard.component.css',
})
export class AdminDashboardComponent implements OnInit {
  private readonly authService = inject(AuthService);
  readonly i18n = inject(I18nService);

  readonly loading = signal(false);
  readonly error = signal('');
  readonly updatingUserId = signal<string | null>(null);
  readonly dashboard = signal<AdminDashboardData | null>(null);
  readonly searchQuery = signal('');
  readonly roleFilter = signal<'all' | 'admin' | 'user'>('all');

  readonly isEs = computed(() => this.i18n.currentLang() === 'es');
  readonly currentUserId = computed(() => this.authService.currentUser()?.id ?? '');

  readonly filteredUsers = computed<AdminUserItem[]>(() => {
    const list = this.dashboard()?.users ?? [];
    const q = this.searchQuery().trim().toLowerCase();
    const role = this.roleFilter();
    return list.filter((u) => {
      if (role !== 'all' && (u.role || 'user') !== role) return false;
      if (!q) return true;
      return u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q);
    });
  });

  ngOnInit(): void {
    this.loadDashboard();
  }

  loadDashboard(): void {
    this.loading.set(true);
    this.error.set('');
    this.authService.getAdminDashboard().subscribe({
      next: (data) => {
        this.dashboard.set(data);
        this.loading.set(false);
      },
      error: () => {
        this.error.set(
          this.isEs()
            ? 'No se pudo cargar el panel de administración.'
            : 'Could not load admin dashboard.',
        );
        this.loading.set(false);
      },
    });
  }

  toggleRole(user: AdminUserItem): void {
    if (this.updatingUserId() || user.id === this.currentUserId()) return;
    const nextRole: 'user' | 'admin' = user.role === 'admin' ? 'user' : 'admin';
    this.updatingUserId.set(user.id);
    this.authService.updateUserRole(user.id, nextRole).subscribe({
      next: (updated) => {
        this.dashboard.update((prev) => {
          if (!prev) return prev;
          const users = prev.users.map((u) => (u.id === updated.id ? updated : u));
          const adminCount = users.filter((u) => u.role === 'admin').length;
          return {
            stats: {
              ...prev.stats,
              totalUsers: users.length,
              adminCount,
              standardUsers: users.length - adminCount,
            },
            users,
          };
        });
        this.updatingUserId.set(null);
      },
      error: () => {
        this.error.set(
          this.isEs()
            ? 'No se pudo actualizar el rol del usuario.'
            : 'Could not update user role.',
        );
        this.updatingUserId.set(null);
      },
    });
  }

  initials(name?: string): string {
    return (name || 'U')
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() || '')
      .join('');
  }

  formatDate(value?: string): string {
    if (!value) return '—';
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return '—';
    return new Intl.DateTimeFormat(this.isEs() ? 'es-ES' : 'en-US', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    }).format(d);
  }
}
