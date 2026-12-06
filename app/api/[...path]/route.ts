import { findRoute, runHandler } from '@/server/dispatch'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ path: string[] }> }

async function handle(request: Request, ctx: Ctx) {
  const { path } = await ctx.params
  const found = findRoute(request.method, path ?? [])
  if (!found) return Response.json({ statusCode: 404, message: 'Not found' }, { status: 404 })
  if (found === 'method-not-allowed') return Response.json({ statusCode: 405, message: 'Method not allowed' }, { status: 405 })
  const mod = await found.route.load()
  return runHandler(mod.default, request, found.params)
}

export { handle as GET, handle as POST, handle as PUT, handle as DELETE, handle as PATCH }
