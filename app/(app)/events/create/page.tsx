import type { Metadata } from 'next'
import { CreateEventForm } from './create-event-form'

export const metadata: Metadata = { title: 'New event' }

export default function CreateEventPage() {
  return <CreateEventForm />
}
