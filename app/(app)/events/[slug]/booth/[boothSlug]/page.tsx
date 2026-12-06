import type { Metadata } from 'next'
import { Suspense } from 'react'
import { BoothDetail } from './booth-detail'

export const metadata: Metadata = { title: 'Booth' }

export default async function BoothPage({ params }: { params: Promise<{ slug: string; boothSlug: string }> }) {
  const { slug, boothSlug } = await params
  return (
    <Suspense>
      <BoothDetail slug={decodeURIComponent(slug)} boothSlug={decodeURIComponent(boothSlug)} />
    </Suspense>
  )
}
