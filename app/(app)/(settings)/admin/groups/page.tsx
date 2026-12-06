import type { Metadata } from 'next'
import { GroupsAdmin } from '@/components/settings/groups-admin'

export const metadata: Metadata = { title: 'Groups' }

export default function Page() {
  return <GroupsAdmin />
}
