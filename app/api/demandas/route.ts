import { NextRequest } from 'next/server'
import { createHash } from 'node:crypto'

import { ApiError, apiSuccess, parseApiInput, withApiUser } from '@/lib/api/server'
import { prisma } from '@/lib/prisma'
import { resolveDemandaBank } from '@/lib/demandaBank'
import { parseCuantiaForStorage } from '@/lib/utils/cuantia'
import { DemandaCreateSchema } from '@/lib/validations/demanda'
import { recordCriticalEvent } from '@/lib/audit/activityEvent'
import { competenciasOJV, cortesOJV, tribunalesOJV } from '@/lib/ojv/catalogo-tribunales'

export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest) {
  return withApiUser(req, 'create demanda', async user => {
    const data = parseApiInput(DemandaCreateSchema, await req.json())
    const { competencia, corte, tribunal: tribunalOJV, ejecutados } = data

    if (
      (competencia && !competenciasOJV.includes(competencia)) ||
      (corte && (!competencia || !cortesOJV(competencia).includes(corte))) ||
      (tribunalOJV && (!competencia || !corte || !tribunalesOJV(competencia, corte).includes(tribunalOJV))) ||
      (data.tribunalId && (competencia || corte || tribunalOJV))
    ) {
      throw new ApiError('VALIDATION_ERROR', 'Revisa la selección de competencia, corte y tribunal', 400)
    }

    const [tribunalOficina, abogado, materia, duplicate] = await Promise.all([
      data.tribunalId ? prisma.tribunal.findFirst({ where: { id: data.tribunalId, officeId: user.officeId } }) : null,
      data.abogadoId ? prisma.abogado.findFirst({ where: { id: data.abogadoId, officeId: user.officeId } }) : null,
      data.materiaId ? prisma.materia.findFirst({ where: { id: data.materiaId, officeId: user.officeId } }) : null,
      prisma.demanda.findFirst({ where: { officeId: user.officeId, rol: data.rol }, select: { id: true } }),
    ])

    if (data.tribunalId && !tribunalOficina) throw new ApiError('NOT_FOUND', 'Tribunal no encontrado o fuera de tu oficina', 404)
    if (data.abogadoId && !abogado) throw new ApiError('NOT_FOUND', 'Abogado no encontrado o fuera de tu oficina', 404)
    if (data.materiaId && !materia) throw new ApiError('NOT_FOUND', 'Materia no encontrada o fuera de tu oficina', 404)
    if (duplicate) throw new ApiError('CONFLICT', `Ya existe una causa con el ROL ${data.rol}`, 409)

    let bancoId: number | null
    try { bancoId = await resolveDemandaBank(user.officeId, abogado?.id ?? null, data.caratula, data.bancoId) }
    catch (error) { throw new ApiError('VALIDATION_ERROR', (error as Error).message, 400) }

    if (data.procuradorId) {
      const procurador = await prisma.procurador.findFirst({
        where: {
          id: data.procuradorId,
          officeId: user.officeId,
          ...(abogado && { abogados: { some: { abogadoId: abogado.id, officeId: user.officeId } } }),
          ...(bancoId && { bancos: { some: { bancoId, officeId: user.officeId } } }),
        },
        select: { id: true },
      })
      if (!procurador) throw new ApiError('NOT_FOUND', 'Procurador no encontrado o fuera de tu oficina', 404)
    }

    const result = await prisma.$transaction(async tx => {
      let tribunalId = tribunalOficina?.id ?? null
      if (tribunalOJV) {
        // Reuse the same office-scoped tribunal when another case selects this catalog entry.
        const hash = createHash('sha256').update(JSON.stringify([user.officeId, corte, tribunalOJV])).digest('hex')
        tribunalId = `ojv-${hash}`
        await tx.tribunal.upsert({
          where: { id: tribunalId },
          create: { id: tribunalId, officeId: user.officeId, nombre: tribunalOJV },
          update: { nombre: tribunalOJV },
        })
      }

      const demanda = await tx.demanda.create({
        data: {
          rol: data.rol,
          caratula: data.caratula,
          bancoId,
          cuantia: parseCuantiaForStorage(data.cuantia),
          abogadoId: abogado?.id ?? null,
          materiaId: data.materiaId ?? null,
          procuradorId: data.procuradorId ?? null,
          officeId: user.officeId,
          userId: user.id,
          ejecutados: {
            create: ejecutados.map(ejecutado => ({
              nombre: ejecutado.nombre,
              rut: ejecutado.rut,
              direccion: ejecutado.direccion || null,
              comunaId: ejecutado.comunaId ?? null,
            })),
          },
        },
        include: {
          abogados: { select: { id: true, nombre: true } },
          ejecutados: { include: { comunas: { select: { id: true, nombre: true } } } },
        },
      })
      const rolCausa = await tx.rolCausa.create({
        data: {
          id: demanda.id,
          demandaId: demanda.id,
          rol: demanda.rol,
          officeId: demanda.officeId,
          competencia: competencia ?? null,
          corte: corte ?? null,
          tribunalId,
          estado: 'pendiente',
          createdAt: demanda.createdAt,
        },
        include: { tribunal: true },
      })
      await recordCriticalEvent(tx, user, {
        eventType: 'case.created',
        module: 'roles',
        result: 'success',
        recordType: 'Demanda',
        recordId: demanda.id,
        rolId: rolCausa.id,
        rol: rolCausa.rol,
        description: 'Demanda y ROL creados.',
        metadata: {
          demandId: demanda.id,
          rolId: rolCausa.id,
          executedPartyCount: ejecutados.length,
          tribunalId,
          lawyerId: abogado?.id ?? null,
        },
      })
      return { ...demanda, tribunal: rolCausa.tribunal, rolId: rolCausa.id }
    }, { timeout: 15000 })

    return apiSuccess(result, 201)
  })
}
