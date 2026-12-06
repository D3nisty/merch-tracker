import type { Metadata } from 'next'
import { PersonsAdmin } from '@/components/settings/persons-admin'

export const metadata: Metadata = { title: 'Persons' }

export default function Page() {
  return <PersonsAdmin />
}
