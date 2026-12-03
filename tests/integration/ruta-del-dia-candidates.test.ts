import { describe, expect, it } from 'vitest'
import { buildVisitCandidates } from '@/lib/ruta-del-dia/candidates'

const ana = { id: 'ana', nombre: 'Ana Pérez', direccion: 'Av. Los Pinos #123, Depto. 4', comuna: { id: 1, nombre: 'Maipú' } }
const jose = { id: 'jose', nombre: 'José Rojas', direccion: 'Los Alerces 12', comuna: { id: 2, nombre: 'Ñuñoa' } }
const maria = { id: 'maria', nombre: 'María Soto', direccion: null, comuna: ana.comuna }
const receipt = { tipo: 'Recibo', pdfId: 'receipt' }
const stamp = { tipo: 'Estampo', currentVersionId: 'version', currentVersion: { deletedAt: null } }

describe('Ruta del día visit candidates', () => {
  it('offers each recipient independently when there are no active notifications', () => {
    const candidates = buildVisitCandidates(null, [ana, maria], [])

    expect(candidates).toMatchObject([
      { id: 'recipient:ana', ejecutadoId: 'ana', notificacionId: null, direccion: ana.direccion },
      { id: 'recipient:maria', ejecutadoId: 'maria', notificacionId: null, direccion: null },
    ])
    expect(buildVisitCandidates(null, [], [])).toMatchObject([{ ejecutadoId: null, direccion: null }])
  })

  it('keeps a receipt-only visit and adds an unrepresented recipient after another visit is recorded', () => {
    const candidates = buildVisitCandidates(null, [ana, jose, maria], [
      { id: 'finished', ejecutadoId: ana.id, meta: {}, documentos: [receipt, stamp] },
      { id: 'pending', ejecutadoId: jose.id, meta: {}, documentos: [receipt] },
    ])

    expect(candidates).toMatchObject([
      { id: 'notification:pending', ejecutadoId: 'jose', notificacionId: 'pending' },
      { id: 'recipient:maria', ejecutadoId: 'maria', notificacionId: null, direccion: null },
    ])
  })

  it('offers both other recipients when the only existing notification is complete', () => {
    const elena = { ...jose, id: 'elena', nombre: 'Elena Soto' }
    const candidates = buildVisitCandidates(null, [ana, jose, elena], [
      { id: 'finished', ejecutadoId: ana.id, meta: {}, documentos: [receipt, stamp] },
    ])

    expect(candidates.map(candidate => candidate.id)).toEqual(['recipient:jose', 'recipient:elena'])
  })

  it.each([
    [{ ejecucion: { fecha: '2026-11-20' } }, []],
    [{ fechaEjecucion: '2026-11-20T12:00:00Z' }, []],
    [{}, [stamp]],
  ])('uses saved execution details or a valid estampo without requiring paperwork to be complete', (meta, documentos) => {
    expect(buildVisitCandidates(null, [ana], [{ id: 'done', ejecutadoId: ana.id, meta, documentos }])).toEqual([])
  })

  it('keeps visits with only a diligence scheduling date or a voided estampo', () => {
    const candidates = buildVisitCandidates({ fechaEjecucion: '2026-11-20' }, [ana], [
      { id: 'pending', ejecutadoId: ana.id, meta: {}, documentos: [{ ...stamp, voidedAt: '2026-11-20' }] },
    ])

    expect(candidates.map(candidate => candidate.id)).toEqual(['notification:pending'])
  })

  it('keeps ambiguous legacy visits visible without proposing duplicate recipients', () => {
    const candidates = buildVisitCandidates(null, [ana, jose], [
      { id: 'legacy', ejecutadoId: null, meta: null, documentos: [] },
    ])

    expect(candidates).toMatchObject([{ id: 'notification:legacy', ejecutadoId: null, direccion: null }])
  })
})
