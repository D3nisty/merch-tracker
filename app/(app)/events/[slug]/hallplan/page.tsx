import type { Metadata } from 'next'
import { Suspense } from 'react'
import { HallPlanPage } from './hall-plan-page'

export const metadata: Metadata = { title: 'Hall plan' }

export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  return (
    <Suspense>
      <HallPlanPage slug={decodeURIComponent(slug)} />
    </Suspense>
  )
}
