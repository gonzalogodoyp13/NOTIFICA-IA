import { NextRequest, NextResponse } from 'next/server'
import { parseApiInput, withApiUser } from '@/lib/api/server'
import { optimizeDailyRoute } from '@/lib/ruta-del-dia/googleRoutePlanning'
import { optimizeRouteSchema } from '@/lib/ruta-del-dia/routePlan'

export const maxDuration = 25

export async function POST(request: NextRequest) {
  return withApiUser(request, 'ruta_del_dia.preview', async () => {
    const input = parseApiInput(optimizeRouteSchema, await request.json().catch(() => null))
    const data = await optimizeDailyRoute(input)
    return NextResponse.json({ ok: true, data }, { headers: { 'Cache-Control': 'no-store' } })
  })
}
