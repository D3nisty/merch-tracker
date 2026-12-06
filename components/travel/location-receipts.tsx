'use client'

import { useMemo, useState } from 'react'
import { Plus, ReceiptText } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useT } from '@/lib/i18n'
import type { Event, Location } from '@/stores/events'
import { PersonDot, useTripPeople } from './receipt-shared'
import { ReceiptUploadDialog } from './receipt-upload-dialog'
import { ReceiptViewerDialog, receiptTitle } from './receipt-viewer-dialog'

/**
 * City receipts for a travel location: a thumbnail strip of existing receipts
 * plus an "add receipt" tile (disabled until the city has at least one shop),
 * the upload dialog and the receipt viewer. Renders nothing for conventions,
 * or for read-only viewers when there are no receipts yet.
 */
export function LocationReceipts({ event, location, canEdit }: { event: Event; location: Location; canEdit: boolean }) {
  const { t } = useT()
  const { byId } = useTripPeople(event)
  const [uploadOpen, setUploadOpen] = useState(false)
  const [viewingId, setViewingId] = useState<string | null>(null)

  const receipts = useMemo(
    () => [...(location.receipts ?? [])].sort((a, b) => a.sortOrder - b.sortOrder || a.createdAt.localeCompare(b.createdAt)),
    [location.receipts],
  )
  const viewing = receipts.find((r) => r.id === viewingId) ?? null
  const hasShops = (location.booths?.length ?? 0) > 0

  if (event.type !== 'travel') return null
  // Nothing to show (or do) yet: read-only viewers, or a city without shops.
  if (!receipts.length && (!canEdit || !hasShops)) return null

  const dialogs = (
    <>
      {canEdit && hasShops && (
        <ReceiptUploadDialog
          open={uploadOpen}
          onOpenChange={setUploadOpen}
          event={event}
          location={location}
          onUploaded={(r) => setViewingId(r.id)}
        />
      )}
      {viewing && (
        <ReceiptViewerDialog
          open
          onOpenChange={(o) => { if (!o) setViewingId(null) }}
          event={event}
          location={location}
          receipt={viewing}
          canEdit={canEdit}
        />
      )}
    </>
  )

  if (!receipts.length) {
    return (
      <>
        <button
          type="button"
          onClick={() => setUploadOpen(true)}
          className="flex h-10 items-center gap-2 rounded-xl border border-dashed border-border px-3.5 text-[13px] font-semibold text-muted-foreground transition-colors hover:border-bought/60 hover:text-bought"
        >
          <ReceiptText className="size-4 text-bought" />
          {t('upload.addLocationReceipt')}
        </button>
        {dialogs}
      </>
    )
  }

  return (
    <div>
      <div className="mb-2 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-faint">
        <ReceiptText className="size-3.5 text-bought" />
        {t('receipts.title')}
        {receipts.length > 0 && <span className="mono text-muted-foreground">· {receipts.length}</span>}
      </div>
      <div className="-mx-3 flex gap-2 overflow-x-auto px-3 pb-1 sm:-mx-4 sm:px-4">
        {receipts.map((r) => {
          const payer = byId(r.paidByPersonId)
          const name = receiptTitle(r, t('catalog.receipt'))
          return (
            <button
              key={r.id}
              type="button"
              onClick={() => setViewingId(r.id)}
              title={name}
              className="group relative size-[76px] shrink-0 overflow-hidden rounded-xl border border-border-soft bg-surface-2 transition-colors hover:border-bought/60 focus-visible:border-bought focus-visible:outline-none"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={r.path} alt={name} className="size-full object-cover transition-transform group-hover:scale-105" />
              <span className="absolute inset-x-0 bottom-0 truncate bg-background/80 px-1.5 py-0.5 text-left text-[10px] font-medium backdrop-blur">{name}</span>
              {payer && <PersonDot person={payer} size="xs" className="absolute right-1 top-1 ring-2 ring-background" />}
            </button>
          )
        })}
        {canEdit && hasShops && (
          <button
            type="button"
            onClick={() => setUploadOpen(true)}
            title={t('upload.addLocationReceipt')}
            className={cn(
              'flex shrink-0 flex-col items-center justify-center gap-1 rounded-xl border-[1.5px] border-dashed border-border text-[11px] font-semibold text-muted-foreground transition-colors',
              'size-[76px] hover:border-bought/60 hover:text-bought',
            )}
          >
            <Plus className="size-4" />
            <span className="max-w-[9rem] text-center leading-tight">{t('receipts.add')}</span>
          </button>
        )}
      </div>

      {dialogs}
    </div>
  )
}
