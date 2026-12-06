import type { Metadata } from 'next'
import { PermissionsAdmin } from '@/components/settings/permissions-admin'

export const metadata: Metadata = { title: 'Permissions' }

export default function Page() {
  return <PermissionsAdmin />
}
