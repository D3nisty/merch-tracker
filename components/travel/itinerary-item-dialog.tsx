'use client'
// CONTRACT (owner: itinerary worker). Single add/edit surface for one itinerary item.
import type { Event, ItineraryItem } from '@/stores/events'

export function ItineraryItemDialog(_props: {
  open: boolean
  onOpenChange: (o: boolean) => void
  event: Event
  /** Edit this item; omit to create. */
  item?: ItineraryItem | null
  /** Pre-select / lock the city when opened from a city. */
  locationId?: string | null
  defaultDate?: string | null
  defaultKind?: ItineraryItem['kind']
}) {
  return null
}
