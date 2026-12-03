import { NextRequest } from 'next/server'
import { apiSuccess, parseApiInput, withApiUser } from '@/lib/api/server'
import { fieldActionSchema } from '@/lib/ruta-del-dia/fieldRoute'
import { getDailyRoute } from '@/lib/ruta-del-dia/planService'
import { applyFieldAction, getFieldRoute } from '@/lib/ruta-del-dia/fieldService'

export const maxDuration = 45

export async function POST(request: NextRequest) {
  return withApiUser(request, 'ruta_del_dia.progress', async user => {
    const action = parseApiInput(fieldActionSchema, await request.json().catch(() => null))
    const result = await applyFieldAction(user, action)
    if (result.href) return apiSuccess(result)

    const saved = await getDailyRoute(user, action.date)
    return apiSuccess({ route: saved ? await getFieldRoute(user, saved) : null })
  })
}
