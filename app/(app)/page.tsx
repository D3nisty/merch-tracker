import type { Metadata } from 'next'
import { Suspense } from 'react'
import { TripsDashboard } from './trips-dashboard'

export const metadata: Metadata = { title: 'Trips' }

export default function HomePage() {
  return (
    <Suspense>
      <TripsDashboard />
    </Suspense>
  )
}
