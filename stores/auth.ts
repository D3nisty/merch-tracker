'use client'

import { create } from 'zustand'
import { api, errorMessage } from '@/lib/api'

export interface AuthUser {
  id: string
  username: string
  role: 'admin' | 'editor' | 'user'
  personId: string | null
  person: { id: string; name: string; color: string } | null
}

type Result = { ok: true } | { ok: false; message: string }

interface AuthState {
  user: AuthUser | null
  /** True until the first /api/auth/me resolves. */
  loading: boolean
  setUser: (u: AuthUser | null) => void
  fetchMe: () => Promise<void>
  login: (username: string, password: string) => Promise<Result>
  logout: () => Promise<void>
  updateMyProfile: (data: { color?: string; name?: string }) => Promise<Result>
  changePassword: (currentPassword: string, newPassword: string) => Promise<Result>
}

// A truthy user missing username/role is treated as logged-out so the UI
// never renders "(no name) · (unknown role)" placeholders.
const sane = (u: AuthUser | null) => (u && u.username && u.role ? u : null)

export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  loading: true,
  setUser: (u) => set({ user: sane(u) }),
  fetchMe: async () => {
    try {
      const u = await api<AuthUser | null>('/api/auth/me', { noAuthRedirect: true })
      set({ user: sane(u) })
    } catch {
      set({ user: null })
    } finally {
      set({ loading: false })
    }
  },
  login: async (username, password) => {
    try {
      const u = await api<AuthUser>('/api/auth/login', { body: { username, password } })
      set({ user: sane(u) })
      return { ok: true }
    } catch (e) {
      return { ok: false, message: errorMessage(e, 'Login failed') }
    }
  },
  logout: async () => {
    try { await api('/api/auth/logout', { method: 'POST' }) } catch {}
    // Shared devices: don't leave this user's cached events / queued marks behind.
    const { clearOfflineUserData } = await import('@/lib/offline')
    await clearOfflineUserData()
    set({ user: null })
  },
  updateMyProfile: async (data) => {
    try {
      await api('/api/auth/me', { method: 'PUT', body: data })
      const u = get().user
      if (u?.person) set({ user: { ...u, person: { ...u.person, ...data } } })
      return { ok: true }
    } catch (e) {
      return { ok: false, message: errorMessage(e, 'Could not update profile') }
    }
  },
  changePassword: async (currentPassword, newPassword) => {
    try {
      await api('/api/auth/change-password', { body: { currentPassword, newPassword } })
      return { ok: true }
    } catch (e) {
      return { ok: false, message: errorMessage(e, 'Could not change password') }
    }
  },
}))

/** Derived flags, mirroring the old Pinia computeds. */
export function useAuth() {
  const user = useAuthStore((s) => s.user)
  const loading = useAuthStore((s) => s.loading)
  return {
    user,
    loading,
    isLoggedIn: user !== null,
    isAdmin: user?.role === 'admin',
    /** Legacy "can mutate" flag: admin or editor role. */
    isEditing: user?.role === 'admin' || user?.role === 'editor',
  }
}
