import { defineEventHandler } from '../h3'
export default defineEventHandler(() => {
  return { ok: true, time: new Date().toISOString(), env: process.env.NODE_ENV ?? 'unknown' }
})
