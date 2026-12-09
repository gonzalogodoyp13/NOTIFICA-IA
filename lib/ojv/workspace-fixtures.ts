// Synthetic references are local display keys. They never enter the browser bridge.
export type CaseScope = { numero: string; tribunal: string; materia: string; corte: string }

const records = [
  { id: 'demo-a', book: '1 Principal', status: 'Realizada', action: 'Notificación de demanda' },
  { id: 'demo-b', book: '1 Principal', status: 'Realizada', action: 'Requerimiento de pago' },
  { id: 'demo-c', book: '2 Apremio', status: 'Pendiente', action: 'Embargo' },
]

export function simulatedRows(view: string, query: string, scope?: CaseScope) {
  if (scope?.materia && scope.materia.trim().toLowerCase() !== 'civil') return []
  const needle = query.trim().toLocaleLowerCase('es')
  return records.map(({ id, book, status, action }) => ({
    id, book, action, status: view === 'Retiro' ? 'Ejemplo de actuación' : status,
    numero: scope?.numero ?? 'C-77-2099',
    tribunal: scope?.tribunal || 'Tribunal de ejemplo',
  })).filter(({ numero, tribunal, book, action, status }) =>
    [numero, tribunal, book, action, status].join(' ').toLocaleLowerCase('es').includes(needle))
}
