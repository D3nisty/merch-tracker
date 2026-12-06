import { defineEventHandler, createError, getRouterParam, readBody } from '../../../h3'
import { useDb } from '../../../db'
import { products, productPersonMarks, persons } from '../../../db/schema'
import { eq, and } from 'drizzle-orm'
import { generateId, now } from '../../../utils/id'
import { requireEventMark, eventIdForProduct, canEditEvent } from '../../../utils/permissions'
import { isEventMemberPerson } from '../../../utils/event-members'

const PAYMENT_METHODS = ['cash', 'card', 'paypal', 'other'] as const
type PaymentMethod = typeof PAYMENT_METHODS[number]

// Set the requesting user's per-person mark on a product (planned / purchased
// flags, quantity, who paid, payment method). Editors may also set the mark for
// any other person (passing `personId` in the body) — useful when an editor is
// shopping with a friend and wants to tick off items for them. View-share users
// may only mark for their own linked person — with one exception: "I bought this
// for you". A viewer may mark a product PURCHASED for another event member
// (participant, owner, or a user with a direct/group share on the event) when
// `paidByPersonId` is their own person. That path never touches the other
// person's planned flag and can't override a purchase someone else recorded.
export default defineEventHandler(async (event) => {
  const productId = getRouterParam(event, 'id')!
  const db = useDb()

  const product = db.select().from(products).where(eq(products.id, productId)).get()
  if (!product) throw createError({ statusCode: 404, message: 'Product not found' })

  const eventId = await eventIdForProduct(productId)
  if (!eventId) throw createError({ statusCode: 404, message: 'Product not found' })
  const user = await requireEventMark(event, eventId)

  const body = await readBody(event) as {
    personId?: string
    isPlanned?: boolean
    isPurchased?: boolean
    quantity?: number
    paidByPersonId?: string | null
    paymentMethod?: string | null
  }

  if (body.paymentMethod != null && !PAYMENT_METHODS.includes(body.paymentMethod as PaymentMethod)) {
    throw createError({ statusCode: 400, message: 'Invalid payment method' })
  }
  if (body.paidByPersonId) {
    const payer = db.select({ id: persons.id }).from(persons).where(eq(persons.id, body.paidByPersonId)).get()
    if (!payer) throw createError({ statusCode: 404, message: 'Payer not found' })
  }

  // Resolve target person. `user.personId` is already on the User row (from
  // getSessionUser), so we don't need to re-SELECT it.
  let targetPersonId: string | null
  let buyingFor = false
  if (body.personId) {
    if (body.personId !== user.personId) {
      const isEditor = await canEditEvent(user, eventId)
      if (!isEditor) {
        const ok = !!user.personId
          && body.paidByPersonId === user.personId
          && isEventMemberPerson(body.personId, eventId)
        if (!ok) throw createError({ statusCode: 403, message: 'Can only mark for your own person' })
        buyingFor = true
      }
    }
    targetPersonId = body.personId
  } else {
    targetPersonId = user.personId ?? null
  }

  if (!targetPersonId) {
    throw createError({ statusCode: 400, message: 'No person linked to this account — ask an admin to create one.' })
  }

  // Confirm the person exists (defensive; users.personId is a FK so this is rare).
  const personExists = db.select({ id: persons.id }).from(persons).where(eq(persons.id, targetPersonId)).get()
  if (!personExists) throw createError({ statusCode: 404, message: 'Person not found' })

  // Wrap upsert + aggregate recompute in a single transaction so the
  // legacy `products.isPlanned`/`isPurchased` aggregates stay in sync with
  // `product_person_marks` even under concurrent writes — and an error
  // mid-recompute rolls back the upsert instead of leaving the row written
  // with a stale aggregate.
  const ts = now()
  const personId = targetPersonId
  const requesterPersonId = user.personId ?? null
  const { allMarks, anyPlanned, anyPurchased } = db.transaction((tx) => {
    const existing = tx.select().from(productPersonMarks)
      .where(and(eq(productPersonMarks.productId, productId), eq(productPersonMarks.personId, personId)))
      .get()

    if (buyingFor && existing?.isPurchased && existing.paidByPersonId !== requesterPersonId) {
      throw createError({ statusCode: 403, message: 'Already bought — only they (or whoever paid) can change it' })
    }

    // Buying for someone never touches their own "planned" wish.
    const nextPlanned = buyingFor
      ? (existing?.isPlanned ?? false)
      : (body.isPlanned ?? existing?.isPlanned ?? false)
    const nextPurchased = body.isPurchased ?? existing?.isPurchased ?? false
    let nextQuantity: number
    if (typeof body.quantity === 'number' && Number.isFinite(body.quantity)) {
      nextQuantity = Math.max(1, Math.floor(body.quantity))
    } else {
      nextQuantity = existing?.quantity ?? 1
    }
    // Payer + method only mean something while purchased; paying for yourself = null.
    let nextPaidBy = body.paidByPersonId !== undefined ? body.paidByPersonId : (existing?.paidByPersonId ?? null)
    if (!nextPurchased || nextPaidBy === personId) nextPaidBy = null
    let nextMethod = body.paymentMethod !== undefined ? body.paymentMethod : (existing?.paymentMethod ?? null)
    if (!nextPurchased) nextMethod = null

    if (!nextPlanned && !nextPurchased) {
      if (existing) {
        tx.delete(productPersonMarks).where(eq(productPersonMarks.id, existing.id)).run()
      }
    } else if (existing) {
      tx.update(productPersonMarks)
        .set({
          isPlanned: nextPlanned,
          isPurchased: nextPurchased,
          quantity: nextQuantity,
          paidByPersonId: nextPaidBy,
          paymentMethod: nextMethod,
          updatedAt: ts,
        })
        .where(eq(productPersonMarks.id, existing.id))
        .run()
    } else {
      tx.insert(productPersonMarks).values({
        id: generateId(),
        productId,
        personId,
        isPlanned: nextPlanned,
        isPurchased: nextPurchased,
        quantity: nextQuantity,
        paidByPersonId: nextPaidBy,
        paymentMethod: nextMethod,
        createdAt: ts,
        updatedAt: ts,
      }).run()
    }

    const marks = tx.select().from(productPersonMarks)
      .where(eq(productPersonMarks.productId, productId))
      .all()
    const planned = marks.some(m => m.isPlanned)
    const purchased = marks.some(m => m.isPurchased)
    tx.update(products)
      .set({ isPlanned: planned, isPurchased: purchased, updatedAt: ts })
      .where(eq(products.id, productId))
      .run()
    return { allMarks: marks, anyPlanned: planned, anyPurchased: purchased }
  })

  return {
    productId,
    marks: allMarks.map(m => ({
      personId: m.personId,
      isPlanned: m.isPlanned,
      isPurchased: m.isPurchased,
      quantity: m.quantity,
      paidByPersonId: m.paidByPersonId ?? null,
      paymentMethod: m.paymentMethod ?? null,
      updatedAt: m.updatedAt,
    })),
    aggregate: { isPlanned: anyPlanned, isPurchased: anyPurchased },
  }
})
