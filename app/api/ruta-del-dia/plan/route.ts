import { revalidatePath } from 'next/cache'
import { NextRequest } from 'next/server'
import { apiSuccess, parseApiInput, withApiUser } from '@/lib/api/server'
import { saveDailyRoute } from '@/lib/ruta-del-dia/planService'
import { saveRouteSchema } from '@/lib/ruta-del-dia/routePlan'

export async function PUT(request: NextRequest) {
  return withApiUser(request, 'ruta_del_dia.saved', async user => {
    const input = parseApiInput(saveRouteSchema, await request.json().catch(() => null))
    const saved = await saveDailyRoute(user, input)
    revalidatePath('/dashboard')
    revalidatePath('/ruta-del-dia')
    return apiSuccess(saved)
  })
}
