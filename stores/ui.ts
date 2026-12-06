'use client'

import { create } from 'zustand'

interface FabAction { label: string; run: () => void }

interface UiState {
  /** Top-bar quick filter, read live by the trips grid. */
  globalSearch: string
  setGlobalSearch: (q: string) => void
  /** ⌘K command palette. */
  searchOpen: boolean
  searchSeed: string
  openSearch: (seed?: string) => void
  closeSearch: () => void
  /** Context-aware mobile "+" button; pages register their primary add action. */
  fab: FabAction | null
  setFab: (fab: FabAction | null) => void
}

export const useUiStore = create<UiState>((set) => ({
  globalSearch: '',
  setGlobalSearch: (globalSearch) => set({ globalSearch }),
  searchOpen: false,
  searchSeed: '',
  openSearch: (seed = '') => set({ searchOpen: true, searchSeed: seed }),
  closeSearch: () => set({ searchOpen: false }),
  fab: null,
  setFab: (fab) => set({ fab }),
}))
