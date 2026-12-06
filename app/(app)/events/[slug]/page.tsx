import type { Metadata } from 'next'
import { EventDetail } from './event-detail'

export const metadata: Metadata = { title: 'Event' }

export default async function EventPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  return <EventDetail slug={decodeURIComponent(slug)} />
}
