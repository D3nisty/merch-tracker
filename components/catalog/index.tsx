'use client'
// PUBLIC CONTRACT for the booth page (owned by the catalog/picker work).
// The booth page renders these; their internals are being built separately.
import type { Booth } from '@/stores/events'

export interface CatalogTabProps {
  booth: Booth
  /** booth.canEdit ?? event.canEdit — per-booth edit right (NOT the role flag). */
  canEdit: boolean
  /** Logged in and event.viewerPersonId set — may mark for own person. */
  canMark: boolean
}

/** Catalog pages of a booth (imageType 'catalog'): viewer + regions + item panel. */
export function CatalogTab(_props: CatalogTabProps) {
  return <div className="rounded-2xl border border-dashed border-border p-10 text-center text-sm text-muted-foreground">Catalog viewer — in progress</div>
}

/** Article gallery (imageType 'article' + sub-images, price sources). */
export function ArticlesTab(_props: CatalogTabProps) {
  return <div className="rounded-2xl border border-dashed border-border p-10 text-center text-sm text-muted-foreground">Article gallery — in progress</div>
}

/** Receipts (imageType 'receipt'): image + purchase checklist. */
export function ReceiptsTab(_props: CatalogTabProps) {
  return <div className="rounded-2xl border border-dashed border-border p-10 text-center text-sm text-muted-foreground">Receipts — in progress</div>
}

/** Upload flow dialog (drop files / URL → choose type → done). */
export function UploadImagesDialog(_props: { open: boolean; onOpenChange: (o: boolean) => void; boothId: string; defaultType?: 'catalog' | 'article' | 'receipt' }) {
  return null
}
