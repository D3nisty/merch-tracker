import { unlink } from 'node:fs/promises'
import { join, basename } from 'node:path'

/**
 * Directory holding runtime uploads. UPLOAD_DIR wins; otherwise
 * ./public/uploads (kept for compatibility with existing installs).
 * Files are always served through app/uploads/[filename]/route.ts.
 */
export function uploadDir(): string {
  return process.env.UPLOAD_DIR ?? join(/*turbopackIgnore: true*/ process.cwd(), 'public', 'uploads')
}

/**
 * Best-effort delete of an uploaded file from the local UPLOAD_DIR.
 *
 * Pass any value stored in a `path` / `iconPath` / `floorPlanImage` column —
 * the helper silently no-ops on external URLs, empty values, anything that
 * doesn't live under `/uploads/`, and on ENOENT (file already gone).
 * Non-ENOENT errors are logged but never thrown — orphan files are
 * preferable to a 500 response on every delete.
 */
export async function deleteUploadedFile(path: string | null | undefined): Promise<void> {
  if (!path) return
  if (!path.startsWith('/uploads/')) return // external URLs stay put

  const filename = basename(path)
  if (!filename || filename.includes('..') || filename.includes('/') || filename.includes('\\')) return

  const fullPath = join(/*turbopackIgnore: true*/ uploadDir(), filename)

  try {
    await unlink(fullPath)
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
      console.warn('[uploads] Failed to delete', fullPath, err)
    }
  }
}

/** Bulk variant — sequential so we don't slam the FS. */
export async function deleteUploadedFiles(paths: Array<string | null | undefined>): Promise<void> {
  for (const p of paths) await deleteUploadedFile(p)
}

/**
 * Every image path referenced by a location's `layout_data` JSON (the OCR /
 * hall-plan pages). Those files are owned by the location just like
 * `floor_plan_image`, so cleanup paths must treat them as references too.
 */
export function layoutImagePaths(layoutData: string | null | undefined): string[] {
  if (!layoutData) return []
  try {
    const parsed = JSON.parse(layoutData) as { images?: Array<{ path?: unknown }> }
    return (parsed.images ?? []).map(i => i?.path).filter((p): p is string => typeof p === 'string' && !!p)
  } catch {
    return []
  }
}
