import type { Metadata } from 'next'
import { BoothInviteLanding } from './booth-invite-landing'

export const metadata: Metadata = { title: 'Booth invite' }

export default async function BoothInvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  return <BoothInviteLanding token={token} />
}
