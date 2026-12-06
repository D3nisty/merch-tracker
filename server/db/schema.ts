import { sqliteTable, text, real, integer, uniqueIndex } from 'drizzle-orm/sqlite-core'

export const users = sqliteTable('users', {
  id: text('id').primaryKey(),
  username: text('username').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  role: text('role', { enum: ['admin', 'editor', 'user'] }).notNull().default('user'),
  // Each user is linked to a Person row (auto-created on signup). The person
  // carries the color used for tagging things on shared events. NULL only for
  // legacy users that haven't been migrated yet.
  personId: text('person_id'),
  createdAt: text('created_at').notNull(),
})

export const sessions = sqliteTable('sessions', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  expiresAt: text('expires_at').notNull(),
  createdAt: text('created_at').notNull(),
})

export const groups = sqliteTable('groups', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  ownerId: text('owner_id').references(() => users.id, { onDelete: 'set null' }),
  createdAt: text('created_at').notNull(),
})

export const groupMembers = sqliteTable('group_members', {
  id: text('id').primaryKey(),
  groupId: text('group_id').notNull().references(() => groups.id, { onDelete: 'cascade' }),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  createdAt: text('created_at').notNull(),
})

export const eventShares = sqliteTable('event_shares', {
  id: text('id').primaryKey(),
  eventId: text('event_id').notNull(),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  level: text('level', { enum: ['view', 'edit'] }).notNull().default('view'),
  createdAt: text('created_at').notNull(),
})

export const eventGroupShares = sqliteTable('event_group_shares', {
  id: text('id').primaryKey(),
  eventId: text('event_id').notNull(),
  groupId: text('group_id').notNull().references(() => groups.id, { onDelete: 'cascade' }),
  level: text('level', { enum: ['view', 'edit'] }).notNull().default('view'),
  createdAt: text('created_at').notNull(),
})

export const eventInvites = sqliteTable('event_invites', {
  id: text('id').primaryKey(),
  eventId: text('event_id').notNull(),
  token: text('token').notNull().unique(),
  level: text('level', { enum: ['view', 'edit'] }).notNull().default('view'),
  createdBy: text('created_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: text('created_at').notNull(),
  expiresAt: text('expires_at'),
})

export const persons = sqliteTable('persons', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  color: text('color').notNull().default('purple'),
  createdAt: text('created_at').notNull(),
})

export const events = sqliteTable('events', {
  id: text('id').primaryKey(),
  slug: text('slug').unique(),
  name: text('name').notNull(),
  type: text('type', { enum: ['convention', 'travel'] }).notNull(),
  // `date` is the start date (kept named `date` for backward compat with
  // legacy single-day events). `dateTo` is the optional end date — when
  // present and != date, the UI renders a range. Conventions span multiple
  // days; travel events can too.
  date: text('date'),
  dateTo: text('date_to'),
  location: text('location'),
  description: text('description'),
  isPublic: integer('is_public', { mode: 'boolean' }).notNull().default(false),
  ownerId: text('owner_id').references(() => users.id, { onDelete: 'set null' }),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
})

// Halls (for conventions) or Cities/Areas (for travel)
export const locations = sqliteTable('locations', {
  id: text('id').primaryKey(),
  eventId: text('event_id').notNull().references(() => events.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  type: text('type', { enum: ['hall', 'city', 'country', 'area', 'district'] }).notNull(),
  floorPlanImage: text('floor_plan_image'),
  layoutData: text('layout_data'),
  notes: text('notes'),
  dateFrom: text('date_from'),
  dateTo: text('date_to'),
  // Travel-planner logistics for a city stop (free text; auto-filled on import).
  transport: text('transport'),
  accommodation: text('accommodation'),
  // Geocoded coordinates for the trip map (route + city pins).
  latitude: real('latitude'),
  longitude: real('longitude'),
  sortOrder: integer('sort_order').notNull().default(0),
  createdAt: text('created_at').notNull(),
})

// Unified per-city travel-planner entry: activities, to-dos, tickets /
// reservations (with an openable link or uploaded screenshot/QR), transport &
// food notes, and quick shopping-wishlist items. `date` (nullable) ties an
// entry to a day for the day-by-day itinerary; `kind` categorises it; `done`
// checks it off (or "bought" for shopping). `price`/`currency` feed the
// per-city budget; `url` + `attachmentPath` make tickets/QRs openable.
export const itineraryItems = sqliteTable('itinerary_items', {
  id: text('id').primaryKey(),
  eventId: text('event_id').notNull().references(() => events.id, { onDelete: 'cascade' }),
  locationId: text('location_id').notNull().references(() => locations.id, { onDelete: 'cascade' }),
  kind: text('kind', { enum: ['activity', 'ticket', 'food', 'transport', 'shopping', 'note'] }).notNull().default('activity'),
  title: text('title').notNull(),
  date: text('date'),
  time: text('time'),
  // Structured transport legs (kind='transport'): from → to, `time` is the
  // departure time and `endTime` the arrival time.
  fromLoc: text('from_loc'),
  toLoc: text('to_loc'),
  endTime: text('end_time'),
  done: integer('done', { mode: 'boolean' }).notNull().default(false),
  price: real('price'),
  currency: text('currency').notNull().default('EUR'),
  url: text('url'),
  // Legacy single-attachment columns (superseded by itinerary_attachments).
  attachmentPath: text('attachment_path'),
  attachmentName: text('attachment_name'),
  notes: text('notes'),
  sortOrder: integer('sort_order').notNull().default(0),
  createdAt: text('created_at').notNull(),
})

// Multiple ticket / reservation files (PDFs or screenshot / QR images) per
// itinerary item. Cascades when the item is removed.
export const itineraryAttachments = sqliteTable('itinerary_attachments', {
  id: text('id').primaryKey(),
  itemId: text('item_id').notNull().references(() => itineraryItems.id, { onDelete: 'cascade' }),
  path: text('path').notNull(),
  name: text('name').notNull(),
  sortOrder: integer('sort_order').notNull().default(0),
  createdAt: text('created_at').notNull(),
})

// People assigned to an itinerary entry. Either a known Person (person_id) —
// pickable from the trip's participants / account users — or a free-text
// `name` for someone without an account. Cascades when the item is removed;
// a person_id assignee also cascades if that Person is deleted.
export const itineraryItemPersons = sqliteTable('itinerary_item_persons', {
  id: text('id').primaryKey(),
  itemId: text('item_id').notNull().references(() => itineraryItems.id, { onDelete: 'cascade' }),
  personId: text('person_id').references(() => persons.id, { onDelete: 'cascade' }),
  name: text('name'),
  sortOrder: integer('sort_order').notNull().default(0),
  createdAt: text('created_at').notNull(),
})
export type ItineraryItemPerson = typeof itineraryItemPersons.$inferSelect
export type NewItineraryItemPerson = typeof itineraryItemPersons.$inferInsert

// Booths (for conventions) or Shops/Stops (for travel)
export const booths = sqliteTable('booths', {
  id: text('id').primaryKey(),
  slug: text('slug'),
  locationId: text('location_id').notNull().references(() => locations.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  boothNr: text('booth_nr'),
  hallNr: text('hall_nr'),
  mapX: real('map_x'),
  mapY: real('map_y'),
  mapW: real('map_w'),
  mapH: real('map_h'),
  website: text('website'),
  notes: text('notes'),
  shopCategory: text('shop_category'),
  personId: text('person_id').references(() => persons.id, { onDelete: 'set null' }),
  // Optional booth icon — either a local upload (`/uploads/icon-xxx.png`) or
  // an external URL (`https://…`). One image per booth; shown on the booth
  // card on the event dashboard AND in the booth detail page header so the
  // user can recognise an artist's branding at a glance.
  iconPath: text('icon_path'),
  sortOrder: integer('sort_order').notNull().default(0),
  // Fandom tags as a JSON string array (e.g. '["Genshin","Vocaloid"]').
  tags: text('tags'),
  // Planned visit day (ISO date within the event's date range), optional.
  visitDay: text('visit_day'),
  createdAt: text('created_at').notNull(),
})

export const boothPricePresets = sqliteTable('booth_price_presets', {
  id: text('id').primaryKey(),
  boothId: text('booth_id').notNull().references(() => booths.id, { onDelete: 'cascade' }),
  label: text('label').notNull(),
  price: real('price').notNull(),
  currency: text('currency').notNull().default('EUR'),
  createdAt: text('created_at').notNull(),
})

// Catalog images uploaded for a booth
export const catalogImages = sqliteTable('catalog_images', {
  id: text('id').primaryKey(),
  boothId: text('booth_id').notNull().references(() => booths.id, { onDelete: 'cascade' }),
  filename: text('filename').notNull(),
  originalName: text('original_name').notNull(),
  path: text('path').notNull(),
  displayMode: text('display_mode', { enum: ['full', 'split'] }).notNull().default('full'),
  splitCount: integer('split_count').default(2),
  sortOrder: integer('sort_order').notNull().default(0),
  customName: text('custom_name'),
  imageType: text('image_type', { enum: ['catalog', 'article', 'receipt'] }).notNull().default('catalog'),
  personId: text('person_id').references(() => persons.id, { onDelete: 'set null' }),
  parentId: text('parent_id'),
  latitude: real('latitude'),
  longitude: real('longitude'),
  // JSON [{ size, price, currency }] — section prices printed on the page ("A3/A4/A6 | 20/15/6€").
  priceList: text('price_list'),
  createdAt: text('created_at').notNull(),
})

// Explicit travel-companion list for an event. Decoupled from event_shares
// (which controls VIEW/EDIT access) so a person can be a participant — and
// thus settle debts on receipts — without having a user account. UI uses
// this list to scope the receipt modal's person chips to "people on this
// trip" instead of every Person row in the DB.
export const eventPersons = sqliteTable('event_persons', {
  id: text('id').primaryKey(),
  eventId: text('event_id').notNull().references(() => events.id, { onDelete: 'cascade' }),
  personId: text('person_id').notNull().references(() => persons.id, { onDelete: 'cascade' }),
  createdAt: text('created_at').notNull(),
}, (t) => ({
  uniq: uniqueIndex('event_persons_uniq').on(t.eventId, t.personId),
}))

// Receipts that span multiple booths within a single location (typically a
// travel city). The image is the same shape as a booth-level receipt
// (catalog_images with imageType='receipt'), but instead of pointing at one
// booth it points at a location — the viewer pulls products from every booth
// under that location so the user can check off purchases that came from
// multiple shops in one trip.
export const locationReceipts = sqliteTable('location_receipts', {
  id: text('id').primaryKey(),
  locationId: text('location_id').notNull().references(() => locations.id, { onDelete: 'cascade' }),
  filename: text('filename').notNull(),
  originalName: text('original_name').notNull(),
  path: text('path').notNull(),
  displayMode: text('display_mode', { enum: ['full', 'split'] }).notNull().default('full'),
  splitCount: integer('split_count').default(2),
  sortOrder: integer('sort_order').notNull().default(0),
  customName: text('custom_name'),
  latitude: real('latitude'),
  longitude: real('longitude'),
  // Person who actually paid the bill. Drives the per-receipt and event-wide
  // settlement math: everybody else with items assigned owes the payer.
  // SET NULL on person delete so a removed traveller doesn't cascade-wipe
  // the receipt itself.
  paidByPersonId: text('paid_by_person_id').references(() => persons.id, { onDelete: 'set null' }),
  createdAt: text('created_at').notNull(),
})

// Ad-hoc items added directly to a city receipt (NOT tied to any booth/
// product). Typical use: a side purchase, a tip, a restaurant cover charge
// — anything the user paid for but doesn't want to model as a "product"
// in any shop. Per-person assignment lives in `locationReceiptItemMarks`
// so the settlement math can treat custom items uniformly with booth
// products.
export const locationReceiptItems = sqliteTable('location_receipt_items', {
  id: text('id').primaryKey(),
  receiptId: text('receipt_id').notNull().references(() => locationReceipts.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  price: real('price'),
  currency: text('currency').notNull().default('EUR'),
  sortOrder: integer('sort_order').notNull().default(0),
  // When true, the settlement math divides `price × sum(per-person quantities)`
  // equally among the persons who claimed the item (rather than charging each
  // marker the full price × their own qty). Use for items the group SHARES.
  splitAmongMarked: integer('split_among_marked', { mode: 'boolean' }).notNull().default(false),
  createdAt: text('created_at').notNull(),
})

// Per-(receipt-item, person) claim. Existence of a row = "this person took
// (quantity) of this item." Removing a row = un-claim. Mirrors the shape of
// `product_person_marks` minus the planned/purchased flags (receipt items
// are purchased by definition — they're on a receipt).
export const locationReceiptItemMarks = sqliteTable('location_receipt_item_marks', {
  id: text('id').primaryKey(),
  itemId: text('item_id').notNull().references(() => locationReceiptItems.id, { onDelete: 'cascade' }),
  personId: text('person_id').notNull().references(() => persons.id, { onDelete: 'cascade' }),
  quantity: integer('quantity').notNull().default(1),
  createdAt: text('created_at').notNull(),
}, (t) => ({
  uniq: uniqueIndex('lri_marks_uniq').on(t.itemId, t.personId),
}))

// Individual products/items to buy
export const products = sqliteTable('products', {
  id: text('id').primaryKey(),
  boothId: text('booth_id').notNull().references(() => booths.id, { onDelete: 'cascade' }),
  catalogImageId: text('catalog_image_id').references(() => catalogImages.id, { onDelete: 'set null' }),
  name: text('name').notNull(),
  description: text('description'),
  price: real('price'),
  currency: text('currency').notNull().default('EUR'),
  quantity: integer('quantity').notNull().default(1),
  size: text('size'),
  category: text('category'),
  isPurchased: integer('is_purchased', { mode: 'boolean' }).notNull().default(false),
  isPlanned: integer('is_planned', { mode: 'boolean' }).notNull().default(false),
  priority: integer('priority').notNull().default(0),
  notes: text('notes'),
  website: text('website'),
  // Region within catalog image (percentage 0-100)
  personId: text('person_id').references(() => persons.id, { onDelete: 'set null' }),
  ownerId: text('owner_id').references(() => users.id, { onDelete: 'set null' }),
  regionX: real('region_x'),
  regionY: real('region_y'),
  regionW: real('region_w'),
  regionH: real('region_h'),
  // When true, on receipts that include this product the settlement math
  // splits `price × sum(per-person quantities)` equally among all persons
  // who marked the product purchased, instead of charging each marker the
  // full unit cost. Per-product so a shared souvenir and a personal item
  // can coexist on the same booth/receipt.
  splitAmongMarked: integer('split_among_marked', { mode: 'boolean' }).notNull().default(false),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
})

export type User = typeof users.$inferSelect
export type NewUser = typeof users.$inferInsert
export type Session = typeof sessions.$inferSelect
export type NewSession = typeof sessions.$inferInsert
export type Group = typeof groups.$inferSelect
export type NewGroup = typeof groups.$inferInsert
export type GroupMember = typeof groupMembers.$inferSelect
export type EventShare = typeof eventShares.$inferSelect
export type NewEventShare = typeof eventShares.$inferInsert
export type EventGroupShare = typeof eventGroupShares.$inferSelect
export type NewEventGroupShare = typeof eventGroupShares.$inferInsert
export type EventInvite = typeof eventInvites.$inferSelect
export type NewEventInvite = typeof eventInvites.$inferInsert
export type Person = typeof persons.$inferSelect
export type NewPerson = typeof persons.$inferInsert
export type BoothPricePreset = typeof boothPricePresets.$inferSelect
export type NewBoothPricePreset = typeof boothPricePresets.$inferInsert
export type Event = typeof events.$inferSelect
export type NewEvent = typeof events.$inferInsert
export type Location = typeof locations.$inferSelect
export type NewLocation = typeof locations.$inferInsert
export type Booth = typeof booths.$inferSelect
export type NewBooth = typeof booths.$inferInsert
export type CatalogImage = typeof catalogImages.$inferSelect
export type NewCatalogImage = typeof catalogImages.$inferInsert
export type LocationReceipt = typeof locationReceipts.$inferSelect
export type NewLocationReceipt = typeof locationReceipts.$inferInsert
export type LocationReceiptItem = typeof locationReceiptItems.$inferSelect
export type NewLocationReceiptItem = typeof locationReceiptItems.$inferInsert
export type LocationReceiptItemMark = typeof locationReceiptItemMarks.$inferSelect
export type NewLocationReceiptItemMark = typeof locationReceiptItemMarks.$inferInsert
export type AppSetting = typeof appSettings.$inferSelect
export type NewAppSetting = typeof appSettings.$inferInsert
export type EventPerson = typeof eventPersons.$inferSelect
export type NewEventPerson = typeof eventPersons.$inferInsert
export type Product = typeof products.$inferSelect
export type NewProduct = typeof products.$inferInsert

// Global app-wide settings managed by admins. Currently used for currency
// conversion (`currency_provider`, `display_currency`). Designed as a generic
// string key/value store so new global settings can be added without schema
// migrations. Reads go through `getAppSetting(key, default)`; writes are
// guarded by `requireRole(['admin'])`.
export const appSettings = sqliteTable('app_settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
  updatedAt: text('updated_at').notNull(),
})

// Per-person mark on a product: each person independently tracks whether
// they plan to buy it / have bought it. Multiple persons can mark the same
// product without owning the catalog rectangle.
export const productPersonMarks = sqliteTable('product_person_marks', {
  id: text('id').primaryKey(),
  productId: text('product_id').notNull().references(() => products.id, { onDelete: 'cascade' }),
  personId: text('person_id').notNull().references(() => persons.id, { onDelete: 'cascade' }),
  isPlanned: integer('is_planned', { mode: 'boolean' }).notNull().default(false),
  isPurchased: integer('is_purchased', { mode: 'boolean' }).notNull().default(false),
  // How many copies this person wants/bought. Defaults to 1 when the mark is
  // first created; ProductItem's stepper writes 2, 3, … as the person buys
  // more of the same item. Used by the discount engine (BOGO/bundle batches
  // count this many units per person) and by the booth header total (sum
  // across persons of qty × price).
  quantity: integer('quantity').notNull().default(1),
  // "Bought for you": the person who actually paid for this purchase (null = the
  // marker paid themselves). Drives mark-based settlements. FK SET NULL.
  paidByPersonId: text('paid_by_person_id').references(() => persons.id, { onDelete: 'set null' }),
  // 'cash' | 'card' | 'paypal' | 'other' — only meaningful while purchased.
  paymentMethod: text('payment_method'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
})

// Per-(event, person) budget + starting cash. Edited only by the person themselves.
export const eventBudgets = sqliteTable('event_budgets', {
  id: text('id').primaryKey(),
  eventId: text('event_id').notNull().references(() => events.id, { onDelete: 'cascade' }),
  personId: text('person_id').notNull().references(() => persons.id, { onDelete: 'cascade' }),
  budget: real('budget'),
  currency: text('currency').notNull().default('EUR'),
  cashStart: real('cash_start'),
  cashCurrency: text('cash_currency').notNull().default('EUR'),
  updatedAt: text('updated_at').notNull(),
}, (t) => ({
  uniq: uniqueIndex('event_budgets_uniq').on(t.eventId, t.personId),
}))
export type EventBudget = typeof eventBudgets.$inferSelect

// Booth-level discount rules. Two shapes, distinguished by `type`:
//   - 'buy_get_free': every batch of `triggerQty` matching units, the cheapest
//     `freeQty` go free. e.g. triggerQty=3, freeQty=1 → "buy 2, get 3rd free".
//   - 'bundle': every batch of `triggerQty` matching units is charged a flat
//     `bundlePrice` (in `bundleCurrency`) instead of the sum of unit prices.
//     Only matches products priced in the same currency. e.g. triggerQty=3,
//     bundlePrice=40, bundleCurrency='EUR' → "3 keychains for €40 (save €5)".
// scopeType + scopeValue narrows the matching products inside the booth.
export const boothDiscounts = sqliteTable('booth_discounts', {
  id: text('id').primaryKey(),
  boothId: text('booth_id').notNull().references(() => booths.id, { onDelete: 'cascade' }),
  label: text('label').notNull(),
  scopeType: text('scope_type').notNull(), // 'size' | 'category'
  scopeValue: text('scope_value').notNull(),
  type: text('type').notNull().default('buy_get_free'), // 'buy_get_free' | 'bundle'
  triggerQty: integer('trigger_qty').notNull(),
  freeQty: integer('free_qty'),               // required for 'buy_get_free'
  bundlePrice: real('bundle_price'),          // required for 'bundle'
  bundleCurrency: text('bundle_currency'),    // required for 'bundle'
  createdAt: text('created_at').notNull(),
})

export type ProductPersonMark = typeof productPersonMarks.$inferSelect
export type NewProductPersonMark = typeof productPersonMarks.$inferInsert
export type BoothDiscount = typeof boothDiscounts.$inferSelect
export type NewBoothDiscount = typeof boothDiscounts.$inferInsert

// Per-booth share — lets the event owner grant a single artist edit access
// to JUST their own booth without exposing the rest of the event. Layered
// on top of (not replacing) event-level shares: if you have event-edit you
// can edit every booth regardless. UNIQUE so granting twice is a no-op.
export const boothShares = sqliteTable('booth_shares', {
  id: text('id').primaryKey(),
  boothId: text('booth_id').notNull().references(() => booths.id, { onDelete: 'cascade' }),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  level: text('level', { enum: ['view', 'edit'] }).notNull().default('edit'),
  createdAt: text('created_at').notNull(),
})

export type BoothShareRow = typeof boothShares.$inferSelect
export type NewBoothShareRow = typeof boothShares.$inferInsert

// Per-booth group share — group members inherit the level (mirrors
// event_group_shares for events). UNIQUE so granting twice updates rather
// than duplicates. Combined with `boothShares` (user-direct) the booth's
// edit pool is union(user-shares) ∪ union(group-shares).
export const boothGroupShares = sqliteTable('booth_group_shares', {
  id: text('id').primaryKey(),
  boothId: text('booth_id').notNull().references(() => booths.id, { onDelete: 'cascade' }),
  groupId: text('group_id').notNull().references(() => groups.id, { onDelete: 'cascade' }),
  level: text('level', { enum: ['view', 'edit'] }).notNull().default('edit'),
  createdAt: text('created_at').notNull(),
})

export type BoothGroupShareRow = typeof boothGroupShares.$inferSelect
export type NewBoothGroupShareRow = typeof boothGroupShares.$inferInsert

// Magic-link invites for booth-level access — mirrors `event_invites` but
// scoped to a single booth. Redeeming creates a `boothShares` row for the
// caller; the token stays valid (multi-use) until revoked or expired.
export const boothInvites = sqliteTable('booth_invites', {
  id: text('id').primaryKey(),
  boothId: text('booth_id').notNull().references(() => booths.id, { onDelete: 'cascade' }),
  token: text('token').notNull().unique(),
  level: text('level', { enum: ['view', 'edit'] }).notNull().default('edit'),
  createdBy: text('created_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: text('created_at').notNull(),
  expiresAt: text('expires_at'),
})

export type BoothInviteRow = typeof boothInvites.$inferSelect
export type NewBoothInviteRow = typeof boothInvites.$inferInsert

// Live booth status shared by the group ("sold out", "restock at 14:00").
// One row per booth; any viewer of the event may set or clear it.
export const boothStatus = sqliteTable('booth_status', {
  boothId: text('booth_id').primaryKey().references(() => booths.id, { onDelete: 'cascade' }),
  status: text('status', { enum: ['open', 'closed', 'sold_out', 'restock'] }).notNull(),
  note: text('note'),
  restockAt: text('restock_at'),
  updatedByPersonId: text('updated_by_person_id').references(() => persons.id, { onDelete: 'set null' }),
  updatedAt: text('updated_at').notNull(),
})

export type BoothStatusRow = typeof boothStatus.$inferSelect
