import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { ApiError, parseApiInput, withApiUser } from '@/lib/api/server'
import { lookupNavigationPoint } from '@/lib/ruta-del-dia/googleAddressLookup'

const requestSchema = z.object({ address: z.string().trim().min(3).max(350) }).strict()

export async function POST(request: NextRequest) {
  return withApiUser(request, 'ruta_del_dia.lookup', async () => {
    const payload: unknown = await request.json().catch(() => null)
    if (!payload) throw new ApiError('VALIDATION_ERROR', 'Indica una dirección para buscar.', 400)
    const { address } = parseApiInput(requestSchema, payload)
    const data = await lookupNavigationPoint(address)
    return NextResponse.json({ ok: true, data }, { headers: { 'Cache-Control': 'no-store' } })
  })
}
