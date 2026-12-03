import 'server-only'

import { prisma } from '@/lib/prisma'
import { buildVisitCandidates, type VisitGroup } from './candidates'

export async function loadVisitGroups(officeId: number, diligenciaIds?: string[]): Promise<VisitGroup[]> {
  const diligencias = await prisma.diligencia.findMany({
    where: {
      ...(diligenciaIds ? { id: { in: diligenciaIds } } : {}),
      estado: { in: ['pendiente', 'completada'] },
      rol: { officeId, estado: { in: ['pendiente', 'en_proceso'] } },
    },
    orderBy: [{ fecha: 'asc' }, { id: 'asc' }],
    select: {
      id: true,
      fecha: true,
      rolId: true,
      meta: true,
      tipo: { select: { nombre: true } },
      rol: {
        select: {
          rol: true,
          demanda: {
            select: {
              officeId: true,
              ejecutados: {
                orderBy: [{ nombre: 'asc' }, { id: 'asc' }],
                select: {
                  id: true,
                  nombre: true,
                  direccion: true,
                  comunas: { select: { id: true, nombre: true, officeId: true } },
                },
              },
            },
          },
        },
      },
      notificaciones: {
        where: { voidedAt: null },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        select: {
          id: true,
          ejecutadoId: true,
          meta: true,
          documentos: {
            where: {
              officeId,
              tipo: 'Estampo',
              voidedAt: null,
              OR: [{ pdfId: { not: null } }, { currentVersion: { is: { deletedAt: null } } }],
            },
            select: { tipo: true, pdfId: true, currentVersionId: true },
          },
        },
      },
    },
  })

  return diligencias.flatMap(diligencia => {
    const demanda = diligencia.rol.demanda
    const recipients = demanda?.officeId === officeId
      ? demanda.ejecutados.map(({ comunas, ...recipient }) => ({
        ...recipient,
        comuna: comunas?.officeId === officeId ? { id: comunas.id, nombre: comunas.nombre } : null,
      }))
      : []
    const visits = buildVisitCandidates(diligencia.meta, recipients, diligencia.notificaciones)
    if (visits.length === 0) return []

    return [{
      diligenciaId: diligencia.id,
      rolId: diligencia.rolId,
      rol: diligencia.rol.rol,
      tipo: diligencia.tipo.nombre,
      fecha: diligencia.fecha.toISOString(),
      visits,
    }]
  })
}
