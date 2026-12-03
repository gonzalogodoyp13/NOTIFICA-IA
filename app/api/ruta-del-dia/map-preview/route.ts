import { NextRequest, NextResponse } from 'next/server'
import { parseApiInput, withApiUser } from '@/lib/api/server'
import { previewDailyRouteMap } from '@/lib/ruta-del-dia/googleRoutePlanning'
import { optimizeRouteSchema } from '@/lib/ruta-del-dia/routePlan'

export async function POST(request: NextRequest) {
  return withApiUser(request, 'ruta_del_dia.map.preview', async () => {
    const input = parseApiInput(optimizeRouteSchema, await request.json().catch(() => null))
    const mapUrl = await previewDailyRouteMap(input)
    return NextResponse.json({ ok: true, data: { mapUrl } }, { headers: { 'Cache-Control': 'no-store' } })
  })
}
