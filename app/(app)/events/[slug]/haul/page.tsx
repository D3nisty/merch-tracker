import type { Metadata } from 'next'
import { Suspense } from 'react'
import { HaulPage } from './haul-page'

export const metadata: Metadata = { title: 'My haul' }

export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  return (
    <Suspense>
      <HaulPage slug={decodeURIComponent(slug)} />
    </Suspense>
  )
}
