import { uploadDir as getUploadDir } from '../../utils/uploads'
import { defineEventHandler, createError, getRouterParam, setHeader, sendStream } from '../../h3'
import { createReadStream, existsSync } from 'node:fs'
import { stat } from 'node:fs/promises'
import { join, extname } from 'node:path'

const MIME: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.svg': 'image/svg+xml',
  '.heic': 'image/heic',
  '.pdf': 'application/pdf',
}

export default defineEventHandler(async (event) => {
  const filename = getRouterParam(event, 'filename') ?? ''

  // Prevent path traversal
  if (!filename || filename.includes('..') || filename.includes('/') || filename.includes('\\')) {
    throw createError({ statusCode: 400, message: 'Invalid filename' })
  }

  const uploadDir = getUploadDir()
  const filePath = join(/*turbopackIgnore: true*/ uploadDir, filename)

  if (!existsSync(filePath)) {
    throw createError({ statusCode: 404, message: 'File not found' })
  }

  const ext = extname(filename).toLowerCase()
  const { size } = await stat(filePath)

  setHeader(event, 'Content-Type', MIME[ext] ?? 'application/octet-stream')
  setHeader(event, 'Content-Length', size)
  setHeader(event, 'Cache-Control', 'public, max-age=2147483648, immutable')

  return sendStream(event, createReadStream(filePath))
})
