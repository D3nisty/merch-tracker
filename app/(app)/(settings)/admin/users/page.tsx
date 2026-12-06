import type { Metadata } from 'next'
import { UsersAdmin } from '@/components/settings/users-admin'

export const metadata: Metadata = { title: 'Users' }

export default function Page() {
  return <UsersAdmin />
}
