import type { Metadata } from 'next'
import { AppSettingsAdmin } from '@/components/settings/app-settings-admin'

export const metadata: Metadata = { title: 'App settings' }

export default function Page() {
  return <AppSettingsAdmin />
}
