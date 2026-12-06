import { defineEventHandler, getRouterParam } from '../../../h3'
import { resolveBudgetContext, readBudget } from '../../../utils/budget'

/** The requester's own budget + starting cash for this event (defaults when unset). */
export default defineEventHandler(async (event) => {
  const { eventId, personId } = await resolveBudgetContext(event, getRouterParam(event, 'id')!)
  return readBudget(eventId, personId)
})
