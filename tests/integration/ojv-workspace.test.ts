import { expect, it } from 'vitest'
import { simulatedRows } from '../../lib/ojv/workspace-fixtures'
import { browserAction, workspaceCapabilities } from '../../lib/ojv/browser-protocol'

it('keeps repeated returns distinct and filters within the selected case', () => {
  const scope = { numero: 'C-88-2099', tribunal: 'Ejemplo', materia: 'Civil', corte: '' }
  expect(simulatedRows('Devolución', 'principal').map(row => row.id)).toEqual(['demo-a', 'demo-b'])
  expect(simulatedRows('Retiro', 'embargo', scope)).toMatchObject([{ numero: scope.numero, book: '2 Apremio' }])
  expect(simulatedRows('Devolución', 'C-77', scope)).toEqual([])
  expect(simulatedRows('Retiro', '', { ...scope, materia: 'Penal' })).toEqual([])
})

it('rejects incompatible capabilities and court writes', () => {
  expect(workspaceCapabilities.safeParse({ protocol: 1, retiro: false, devolucion: false, writes: true }).success).toBe(false)
  for (const action of ['retirar', 'cerrar', 'eliminar', 'upload']) {
    expect(browserAction.safeParse({ action }).success).toBe(false)
  }
})

it('replays sanitized list markup without exposing references or evaluating handlers', async () => {
  const { readReturnRows } = await import('../../lib/ojv/return-html')
  const row = (handler: string) => '<tr><td><a onclick="' + handler + '">C-77-2099</a></td></tr>'
  let index = 0
  const issue = () => String(++index)
  const result = readReturnRows(row("detalleActu('synthetic-a')") + row("detalleActu('synthetic-b')"), issue)
  expect(result.rows).toEqual([{ handle: '1', rit: 'C-77-2099' }, { handle: '2', rit: 'C-77-2099' }])
  expect(result.references.get('2')).toBe('synthetic-b')
  expect(readReturnRows('<tr><td>Sin Registros</td></tr>', issue).rows).toEqual([])
  expect(() => readReturnRows(row('detalleActu(1);other()'), issue)).toThrow()
  expect(() => readReturnRows('<p>Login</p>', issue)).toThrow()
})

it('renders general navigation and preserves scoped Folios as the initial view', async () => {
  const { createElement } = await import('react')
  const { renderToStaticMarkup } = await import('react-dom/server')
  const { default: Workspace } = await import('../../components/OjvWorkspace')
  const general = renderToStaticMarkup(createElement(Workspace, { config: null }))
  expect(general).toContain('Retiro de actuación')
  expect(general).toContain('Devolución')
  expect(general).not.toContain('Simulación local')
  const scope = { numero: 'C-77-2099', tribunal: 'Ejemplo', corte: '', materia: 'Civil' }
  const scoped = renderToStaticMarkup(createElement(Workspace, { config: null, scope }, 'Legacy documents'))
  expect(scoped).toContain('Folios')
  expect(scoped).toContain('Legacy documents')
  expect(scoped).not.toContain('Retiro de actuación')
})
