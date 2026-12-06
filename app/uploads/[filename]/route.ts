import handler from '@/server/routes/uploads/[filename].get'
import { runHandler } from '@/server/dispatch'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

// Runtime-uploaded files are read from UPLOAD_DIR on every request. Don't
// move this to /public — Next serves /public from a build-time snapshot.
export async function GET(request: Request, ctx: { params: Promise<{ filename: string }> }) {
  const { filename } = await ctx.params
  return runHandler(handler, request, { filename })
}
