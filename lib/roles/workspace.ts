import { prisma } from '@/lib/prisma'
import { hasStoredPdf } from '@/lib/documents/storage'

export async function loadRoleHeaderData(roleId: string, officeId: number) {
  const rolCausa = await prisma.rolCausa.findFirst({
    where: {
      id: roleId,
      officeId,
    },
    include: {
      tribunal: {
        select: {
          id: true,
          nombre: true,
          direccion: true,
          comuna: true,
        },
      },
    },
  })

  if (!rolCausa) {
    return null
  }

  return {
    rol: {
      id: rolCausa.id,
      numero: rolCausa.rol,
      estado: rolCausa.estado,
      createdAt: rolCausa.createdAt.toISOString(),
      competencia: rolCausa.competencia,
      corte: rolCausa.corte,
    },
    tribunal: rolCausa.tribunal
      ? {
          id: rolCausa.tribunal.id,
          nombre: rolCausa.tribunal.nombre,
          direccion: rolCausa.tribunal.direccion ?? null,
          comuna: rolCausa.tribunal.comuna ?? null,
        }
      : null,
  }
}

export async function loadRoleSummaryData(roleId: string, officeId: number) {
  const rolCausa = await prisma.rolCausa.findFirst({
    where: {
      id: roleId,
      officeId,
    },
    include: {
      tribunal: {
        select: {
          id: true,
          nombre: true,
          direccion: true,
          comuna: true,
        },
      },
      demanda: {
        include: {
          materia: true,
          ejecutados: {
            include: {
              comunas: {
                select: {
                  id: true,
                  nombre: true,
                },
              },
            },
          },
          abogados: {
            include: {
              bancos: {
                select: {
                  banco: {
                    select: {
                      id: true,
                      nombre: true,
                    },
                  },
                },
              },
            },
          },
          procurador: {
            select: {
              id: true,
              nombre: true,
            },
          },
        },
      },
      diligencias: {
        include: {
          tipo: {
            select: {
              id: true,
              nombre: true,
              descripcion: true,
            },
          },
        },
        orderBy: {
          createdAt: 'desc',
        },
      },
      documentos: {
        where: { voidedAt: null },
        include: {
          diligencia: {
            include: {
              tipo: {
                select: {
                  nombre: true,
                },
              },
            },
          },
          estampo: {
            select: {
              id: true,
              nombre: true,
              tipo: true,
            },
          },
          estampoBase: {
            select: {
              id: true,
              nombreVisible: true,
              categoria: true,
            },
          },
          currentVersion: true,
        },
        orderBy: {
          createdAt: 'desc',
        },
      },
      notas: {
        select: {
          id: true,
          contenido: true,
          userId: true,
          createdAt: true,
        },
        orderBy: {
          createdAt: 'desc',
        },
      },
      recibos: {
        where: { status: 'ACTIVE' },
        select: {
          id: true,
          notificacionId: true,
          documentoId: true,
          documentVersionId: true,
          bancoId: true,
          numeroRecibo: true,
          monto: true,
          medio: true,
          ref: true,
          fechaEjecucion: true,
          fechaRecibo: true,
          status: true,
          supersedesReciboId: true,
          createdAt: true,
        },
        orderBy: [{ fechaRecibo: 'desc' }, { createdAt: 'desc' }],
      },
    },
  })

  if (!rolCausa) {
    return null
  }

  const rol = {
    id: rolCausa.id,
    numero: rolCausa.rol,
    estado: rolCausa.estado,
    createdAt: rolCausa.createdAt.toISOString(),
  }

  const tribunal = rolCausa.tribunal
    ? {
        id: rolCausa.tribunal.id,
        nombre: rolCausa.tribunal.nombre,
        direccion: rolCausa.tribunal.direccion ?? null,
        comuna: rolCausa.tribunal.comuna ?? null,
      }
    : null

  const demanda = rolCausa.demanda
    ? {
        id: rolCausa.demanda.id,
        cuantia: rolCausa.demanda.cuantia ?? null,
        caratula: rolCausa.demanda.caratula ?? null,
        bancoId: rolCausa.demanda.bancoId,
        materia: rolCausa.demanda.materia
          ? {
              id: rolCausa.demanda.materia.id,
              nombre: rolCausa.demanda.materia.nombre,
            }
          : null,
        ejecutados: rolCausa.demanda.ejecutados
          ? rolCausa.demanda.ejecutados.map(ej => ({
              id: ej.id,
              nombre: ej.nombre,
              rut: ej.rut,
              direccion: ej.direccion ?? null,
              comuna: ej.comunas
                ? {
                    id: ej.comunas.id,
                    nombre: ej.comunas.nombre,
                  }
                : null,
            }))
          : [],
        procurador: rolCausa.demanda.procurador
          ? {
              id: rolCausa.demanda.procurador.id,
              nombre: rolCausa.demanda.procurador.nombre,
            }
          : null,
      }
    : null

  const abogado = rolCausa.demanda?.abogados
    ? {
        id: rolCausa.demanda.abogados.id ?? null,
        nombre: rolCausa.demanda.abogados.nombre ?? null,
        rut: rolCausa.demanda.abogados.rut ?? null,
        email: rolCausa.demanda.abogados.email ?? null,
        telefono: rolCausa.demanda.abogados.telefono ?? null,
        bancos: (rolCausa.demanda.abogados.bancos ?? []).map(item => ({
          banco: {
            id: item.banco.id,
            nombre: item.banco.nombre,
          },
        })),
      }
    : null

  const allDates: Date[] = [
    ...rolCausa.diligencias.map(d => d.createdAt),
    ...rolCausa.documentos.map(d => d.createdAt),
    ...rolCausa.notas.map(n => n.createdAt),
    ...rolCausa.recibos.map(r => r.createdAt),
  ]
  const ultimaActividad =
    allDates.length > 0
      ? new Date(Math.max(...allDates.map(d => d.getTime()))).toISOString()
      : null

  const kpis = {
    diligenciasTotal: rolCausa.diligencias.length,
    diligenciasPendientes: rolCausa.diligencias.filter(d => d.estado === 'pendiente').length,
    diligenciasCompletadas: rolCausa.diligencias.filter(d => d.estado === 'completada').length,
    documentosTotal: rolCausa.documentos.length,
    notasTotal: rolCausa.notas.length,
    recibosTotal: rolCausa.recibos.length,
  }

  const resumenDiligencias = rolCausa.diligencias.map(d => ({
    id: d.id,
    tipo: {
      id: d.tipo.id,
      nombre: d.tipo.nombre,
      descripcion: d.tipo.descripcion ?? null,
    },
    estado: d.estado,
    fecha: d.fecha.toISOString(),
    meta: d.meta as Record<string, unknown> | null,
    createdAt: d.createdAt.toISOString(),
  }))

  const resumenDocumentos = rolCausa.documentos.map(doc => ({
    id: doc.id,
    nombre: doc.nombre,
    tipo: doc.tipo,
    version: doc.version,
    hasPdf: hasStoredPdf(doc),
    createdAt: doc.createdAt.toISOString(),
    diligenciaId: doc.diligenciaId ?? doc.diligencia?.id ?? null,
    notificacionId: doc.notificacionId ?? null,
    generatedByUserId: doc.generatedByUserId ?? null,
    generatedAt: doc.generatedAt ? doc.generatedAt.toISOString() : null,
    sourceTemplate: doc.sourceTemplate ?? null,
    generationVariables: doc.generationVariables ?? null,
    generationVersion: doc.generationVersion ?? 1,
    diligencia: doc.diligencia
      ? {
          id: doc.diligencia.id,
          tipo: doc.diligencia.tipo?.nombre ?? null,
        }
      : null,
    estampo: doc.estampo
      ? {
          id: doc.estampo.id,
          nombre: doc.estampo.nombre,
          tipo: doc.estampo.tipo,
        }
      : null,
    estampoBase: doc.estampoBase
      ? {
          id: doc.estampoBase.id,
          nombreVisible: doc.estampoBase.nombreVisible,
          categoria: doc.estampoBase.categoria,
        }
      : null,
  }))

  const resumenNotas = rolCausa.notas.map(nota => ({
    id: nota.id,
    contenido: nota.contenido,
    userId: nota.userId,
    createdAt: nota.createdAt.toISOString(),
  }))

  const resumenRecibos = rolCausa.recibos.map(recibo => ({
    id: recibo.id,
    notificacionId: recibo.notificacionId ?? null,
    documentoId: recibo.documentoId ?? null,
    documentVersionId: recibo.documentVersionId ?? null,
    bancoId: recibo.bancoId ?? null,
    numeroRecibo: recibo.numeroRecibo ?? null,
    monto: Number(recibo.monto),
    medio: recibo.medio,
    ref: recibo.ref ?? null,
    fechaEjecucion: recibo.fechaEjecucion ? recibo.fechaEjecucion.toISOString() : null,
    fechaRecibo: (recibo.fechaRecibo ?? recibo.createdAt).toISOString(),
    status: recibo.status,
    supersedesReciboId: recibo.supersedesReciboId ?? null,
    createdAt: recibo.createdAt.toISOString(),
  }))

  return {
    rol,
    tribunal,
    demanda,
    abogado,
    ultimaActividad,
    kpis,
    resumen: {
      diligencias: resumenDiligencias,
      documentos: resumenDocumentos,
      notas: resumenNotas,
      recibos: resumenRecibos,
    },
  }
}
