/**
 * Modelo de Usuario autenticado en el cliente.
 */
export interface User {
  id: string;
  name: string;
  email: string;
  avatar?: string;
  role?: string;
}

/**
 * Respuesta del servidor tras login o registro.
 */
export interface AuthResponse {
  accessToken: string;
  user: User;
}

export interface AdminUserItem {
  id: string;
  name: string;
  email: string;
  role: 'user' | 'admin' | string;
  avatar?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface AdminDashboardData {
  stats: {
    totalUsers: number;
    adminCount: number;
    standardUsers: number;
    activeSessions: number;
  };
  users: AdminUserItem[];
}
