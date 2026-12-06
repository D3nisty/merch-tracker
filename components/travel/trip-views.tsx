'use client'
// CONTRACT (owner: itinerary worker). Travel schedule views on the event page.
import type { Event } from '@/stores/events'

/** Day-by-day schedule. `focusToday` = the "Today" view (today + next planned day). */
export function TripTimetable(_props: { event: Event; focusToday?: boolean }) {
  return <div className="rounded-2xl border border-dashed border-border p-10 text-center text-sm text-muted-foreground">Timetable — in progress</div>
}

/** Day-column time grid with positioned blocks. */
export function TripCalendar(_props: { event: Event }) {
  return <div className="rounded-2xl border border-dashed border-border p-10 text-center text-sm text-muted-foreground">Calendar — in progress</div>
}
