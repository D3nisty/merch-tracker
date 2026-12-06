'use client'

import { create } from 'zustand'
import { api } from '@/lib/api'

export interface Person {
  id: string
  name: string
  color: string
  createdAt: string
}

const COLORS = ['purple', 'blue', 'green', 'yellow', 'red', 'pink', 'orange', 'teal']
const LS_KEY = 'merch-current-person'

interface PersonsState {
  persons: Person[]
  /** "View as" override; null → the logged-in user's own person. */
  currentPersonId: string | null
  init: () => void
  fetchPersons: () => Promise<void>
  createPerson: (name: string) => Promise<Person>
  deletePerson: (id: string) => Promise<void>
  selectPerson: (id: string | null) => void
}

function persist(id: string | null) {
  try {
    if (id) localStorage.setItem(LS_KEY, id)
    else localStorage.removeItem(LS_KEY)
  } catch {}
}

export const usePersonsStore = create<PersonsState>((set, get) => ({
  persons: [],
  currentPersonId: null,
  init: () => {
    try {
      const saved = localStorage.getItem(LS_KEY)
      if (saved) set({ currentPersonId: saved })
    } catch {}
  },
  fetchPersons: async () => {
    const persons = await api<Person[]>('/api/persons')
    set({ persons })
    const cur = get().currentPersonId
    if (cur && !persons.find((p) => p.id === cur)) get().selectPerson(null)
  },
  createPerson: async (name) => {
    const color = COLORS[get().persons.length % COLORS.length]
    const created = await api<Person>('/api/persons', { body: { name, color } })
    set({ persons: [...get().persons, created] })
    return created
  },
  deletePerson: async (id) => {
    await api(`/api/persons/${id}`, { method: 'DELETE' })
    set({ persons: get().persons.filter((p) => p.id !== id) })
    if (get().currentPersonId === id) get().selectPerson(null)
  },
  selectPerson: (id) => {
    set({ currentPersonId: id })
    persist(id)
  },
}))
