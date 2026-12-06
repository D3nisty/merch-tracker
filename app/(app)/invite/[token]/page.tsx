import type { Metadata } from 'next'
import { InviteLanding } from './invite-landing'

export const metadata: Metadata = { title: 'Invite' }

export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  return <InviteLanding token={token} />
}
