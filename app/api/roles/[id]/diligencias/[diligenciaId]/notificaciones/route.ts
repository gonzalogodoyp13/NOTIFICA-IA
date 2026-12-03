import { workflowTransaction } from '@/lib/signing/transaction'
import { NextRequest, NextResponse } from 'next/server'

import { ApiError, handleApiError, withApiUser } from '@/lib/api/server'
import { prisma } from '@/lib/prisma'
import { assertRoleWorkflowWritable } from '@/lib/roles/workflowState'
import { createWorkflowNotification } from '@/lib/workflow/createNotification'

export const dynamic = 'force-dynamic'

export async function POST(
  req: NextRequest,
  props: { params: Promise<{ id: string; diligenciaId: string }> }
) {
  const params = await props.params;
  return withApiUser(req, 'notification.create', async user => {
   try {

    // Verificar que el rol pertenece a la oficina del usuario
    const rol = await prisma.rolCausa.findFirst({
      where: {
        id: params.id,
        officeId: user.officeId,
      },
      select: { id: true, estado: true },
    })

    if (!rol) {
      return NextResponse.json(
        { ok: false, error: 'Rol no encontrado o no pertenece a tu oficina' },
        { status: 404 }
      )
    }

    assertRoleWorkflowWritable(rol.estado)

    // Parse request body (allow empty for backward compatibility)
    const body = await req.json().catch(() => ({}))
    const ejecutadoIdFromBody = typeof body?.ejecutadoId === 'string' ? body.ejecutadoId : null

    // Verificar que la diligencia pertenece al rol
    const diligencia = await prisma.diligencia.findFirst({
      where: {
        id: params.diligenciaId,
        rolId: rol.id,
      },
      include: {
        rol: {
          include: {
            demanda: {
              include: {
                ejecutados: true,
              },
            },
          },
        },
      },
    })

    if (!diligencia) {
      return NextResponse.json(
        { ok: false, error: 'Diligencia no encontrada o no pertenece a este ROL' },
        { status: 404 }
      )
    }

    // Get ejecutados from demanda
    const ejecutados = diligencia.rol?.demanda?.ejecutados ?? []
    const ejecutadosCount = ejecutados.length

    // Validation rules
    let finalEjecutadoId: string

    if (ejecutadosCount === 0) {
      return NextResponse.json(
        { ok: false, error: 'No se puede crear notificación: la demanda no tiene ejecutados registrados' },
        { status: 400 }
      )
    } else if (ejecutadosCount === 1) {
      // Auto-select if only 1 ejecutado
      finalEjecutadoId = ejecutados[0].id
      // If body provided ejecutadoId, validate it matches
      if (ejecutadoIdFromBody && ejecutadoIdFromBody !== finalEjecutadoId) {
        return NextResponse.json(
          { ok: false, error: 'El ejecutado proporcionado no pertenece a esta demanda' },
          { status: 400 }
        )
      }
    } else {
      // Multiple ejecutados: require selection
      if (!ejecutadoIdFromBody) {
        return NextResponse.json(
          { ok: false, error: 'Se requiere seleccionar un ejecutado (la demanda tiene múltiples ejecutados)' },
          { status: 400 }
        )
      }
      // Validate ejecutadoId belongs to demanda
      const isValidEjecutado = ejecutados.some(e => e.id === ejecutadoIdFromBody)
      if (!isValidEjecutado) {
        return NextResponse.json(
          { ok: false, error: 'El ejecutado seleccionado no pertenece a esta demanda' },
          { status: 400 }
        )
      }
      finalEjecutadoId = ejecutadoIdFromBody
    }

    // Crear nueva notificación
    const notificacion = await workflowTransaction(prisma, { officeId: user.officeId, userId: user.id }, tx =>
      createWorkflowNotification(tx, user, {
        diligenciaId: params.diligenciaId,
        rolId: rol.id,
        recipientId: finalEjecutadoId,
        bankId: diligencia.rol.demanda?.bancoId ?? null,
      })
    )

    return NextResponse.json({
      ok: true,
      data: {
        id: notificacion.id,
        diligenciaId: notificacion.diligenciaId,
        ejecutadoId: notificacion.ejecutadoId,
        meta: notificacion.meta,
        createdAt: notificacion.createdAt.toISOString(),
        updatedAt: notificacion.updatedAt ? notificacion.updatedAt.toISOString() : null,
        workflowStatus: 'nueva',
        step1Done: false,
        step2Done: false,
        step3Done: false,
        latestReciboId: null,
        latestEstampoId: null,
        latestEstampo: null,
      },
    })
  } catch (error) {
    if (!(error instanceof ApiError)) {
      console.error('API operation failed')
    }
    return handleApiError(error, { operation: 'notification.create', request: req })
  }
  })
}
