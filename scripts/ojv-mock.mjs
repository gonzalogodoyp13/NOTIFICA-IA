import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { randomUUID } from 'node:crypto'
import { PDFDocument } from 'pdf-lib'

const host = '127.0.0.1'
const port = 4317
const scenario = process.env.OJV_MOCK_SCENARIO ?? 'normal'
const reference = JSON.parse(readFileSync(new URL('../lib/ojv/mock-reference.json', import.meta.url), 'utf8'))
const credentials = JSON.parse(readFileSync(new URL('../lib/ojv/mock-credentials.json', import.meta.url), 'utf8'))
const sessions = new Map()
const sessionDurationMs = 15 * 60_000
const caseNumber = [reference.libro, reference.rol, reference.anio].join('-')
const caseId = 'causa-demo'
const demanda = 'demanda-demo'
const sessionRequiredPaths = new Set([
  '/relator/civil/consultaRitCivil.php',
  '/relator/civil/modal/causaCivil.php',
  '/relator/civil/documentos/docuS.php',
  '/relator/civil/documentos/docu.php',
])
const cuadernos = [
  {
    id: 'principal',
    nombre: 'Principal',
    folios: [
      { id: 'principal-1', numero: 1, tramite: 'Ingreso de la demanda', descripcionTramite: 'Demanda de prueba', fechaTramite: '01/01/2099', hasPdf: true },
      { id: 'principal-2', numero: 2, tramite: 'Constancia de prueba', descripcionTramite: '', fechaTramite: '02/01/2099', hasPdf: false },
    ],
  },
  {
    id: 'apremio',
    nombre: 'Apremio',
    folios: [
      { id: 'apremio-1', numero: 1, tramite: 'Resolución de prueba', descripcionTramite: 'Actuación de prueba', fechaTramite: '03/01/2099', hasPdf: true },
    ],
  },
].slice(0, scenario === 'single-cuaderno' ? 1 : undefined)

async function createPdf(title, description) {
  const pdf = await PDFDocument.create()
  pdf.setTitle(`OJV de prueba · ${title}`)
  const page = pdf.addPage([595, 842])
  page.drawText('Documento de prueba', { x: 56, y: 756, size: 25 })
  page.drawText(`ROL ${caseNumber}\n${description}\n\nDatos sintéticos de Notifica IA.`, {
    x: 56, y: 704, size: 13, lineHeight: 23,
  })
  return pdf.save()
}

const demandaPdf = await createPdf('Texto de demanda', 'Texto de demanda')
const folioPdfs = new Map()
for (const cuaderno of cuadernos) {
  for (const folio of cuaderno.folios.filter(folio => folio.hasPdf)) {
    const title = `Cuaderno ${cuaderno.nombre} · Folio ${folio.numero}`
    folioPdfs.set(folio.id, await createPdf(title, `${title}\n${folio.tramite}`))
  }
}

function json(response, value) {
  response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(value))
}

function html(response, value) {
  response.writeHead(200, { 'Content-Type': 'text/html; charset=UTF-8' }).end(value)
}

function caseDetail(current) {
  const options = cuadernos.map(({ id, nombre }) =>
    `<option value="${id}"${id === current.id ? ' selected' : ''}>${nombre}</option>`).join('')
  const folios = current.folios.map(folio => {
    const pdf = folio.hasPdf
      ? `<form action="/relator/civil/documentos/docuS.php" method="get" target="_blank"><input type="hidden" name="dtaDoc" value="${folio.id}"><button>Abrir PDF</button></form>`
      : ''
    return `<tr><td>${folio.numero}</td><td>${pdf}</td><td>${folio.tramite}</td><td>${folio.descripcionTramite}</td><td>${folio.fechaTramite}</td></tr>`
  }).join('')
  return `<div>
    <form action="/relator/civil/documentos/docu.php" method="get" target="_blank"><input type="hidden" name="valorEncTxtDmda" value="${demanda}"><button>Texto de demanda</button></form>
    <select id="selCuaderno">${options}</select>
    <table><thead><tr><th>Folio</th><th>Doc.</th><th>Trámite</th><th>Desc. Trámite</th><th>Fec. Trámite</th></tr></thead><tbody>${folios}</tbody></table>
  </div>`
}

function sendPdf(response, pdf) {
  if (!pdf) return response.writeHead(404).end()
  response.writeHead(200, { 'Content-Type': 'application/pdf', 'Content-Length': pdf.length }).end(pdf)
}

async function handleRequest(request, response) {
  const url = new URL(request.url, `http://${host}:${port}`)
  const token = request.headers.authorization?.replace(/^Bearer /, '')
  const hasSession = (sessions.get(token) ?? 0) > Date.now()
  if (token && !hasSession) sessions.delete(token)

  if (url.pathname === '/mock/session' && request.method === 'GET') {
    return response.writeHead(hasSession ? 204 : 401).end()
  }
  if (url.pathname === '/mock/session' && request.method === 'DELETE') {
    sessions.delete(token)
    return response.writeHead(204).end()
  }
  if (sessionRequiredPaths.has(url.pathname) && (!hasSession || scenario === 'expired-session')) {
    return response.writeHead(200, { 'Content-Type': 'text/html; charset=UTF-8' }).end('<p>Acceso denegado</p>')
  }
  if (scenario === 'timeout' && url.pathname === '/relator/civil/consultaRitCivil.php') {
    const timer = setTimeout(() => response.writeHead(503).end(), 10_000)
    response.once('close', () => clearTimeout(timer))
    return
  }

  if (request.method === 'GET') {
    if (url.pathname === '/relator/civil/documentos/docuS.php') {
      return sendPdf(response, folioPdfs.get(url.searchParams.get('dtaDoc')))
    }
    if (url.pathname === '/relator/civil/documentos/docu.php' && url.searchParams.get('valorEncTxtDmda') === demanda) {
      return sendPdf(response, demandaPdf)
    }
    return response.writeHead(404).end()
  }
  if (request.method !== 'POST') return response.writeHead(404).end()

  const chunks = []
  for await (const chunk of request) chunks.push(chunk)
  const form = new URLSearchParams(Buffer.concat(chunks).toString())
  const matches = fields => Object.entries(fields).every(([key, value]) => form.get(key) === value)
  switch (url.pathname) {
    case '/mock/session': {
      if (scenario === 'rejected-credentials' || !matches(credentials)) return response.writeHead(401).end()
      const now = Date.now()
      for (const [id, expiresAt] of sessions) if (expiresAt <= now) sessions.delete(id)
      const id = randomUUID()
      sessions.set(id, now + sessionDurationMs)
      return json(response, { token: id })
    }
    case '/relator/cargaCombos/cargaComboCortes.php':
      if (!matches({ codCompetencia: '3', cargo: '3' })) break
      return html(response,
        `<option value="${reference.codigoCorte}">${reference.corte}</option>\n<option value="901">Otra Corte de Prueba</option>`,
      )
    case '/combosJSON/leeTrib.php':
      if (!matches({ codCompetencia: '3', tipoBusqueda: '1' })) break
      if (form.get('codCorte') === '901') return json(response, [])
      if (form.get('codCorte') !== reference.codigoCorte) break
      return json(response, [{ COD_TRIBUNAL: reference.codigoTribunal, GLS_TRIBUNAL: reference.tribunal }])
    case '/relator/civil/consultaRitCivil.php':
      if (!matches({
        competencia: '3', conCorte: reference.codigoCorte, conTribunal: reference.codigoTribunal,
        conTipoCausa: reference.libro, conRolCausa: reference.rol, conEraCausa: reference.anio,
      })) break
      return html(response, `<table><thead><tr><th>ROL</th><th>Caratulado</th><th>Detalle</th></tr></thead>
        <tbody><tr><td>${caseNumber}</td><td>Ejemplo / Demostración</td>
        <td><i onClick="detalleCausaCivil('${caseId}', 'unused-demo');"></i></td></tr></tbody></table>`)
    case '/relator/civil/modal/causaCivil.php': {
      const selection = form.get('dtaCausa')
      const current = selection === caseId ? cuadernos[0] : cuadernos.find(cuaderno => cuaderno.id === selection)
      if (!current) break
      return html(response, caseDetail(current))
    }
  }
  response.writeHead(404).end()
}

createServer((request, response) => {
  handleRequest(request, response).catch(() => {
    if (response.headersSent) return response.destroy()
    response.writeHead(500).end()
  })
}).listen(port, host, () => {
  console.log(`OJV de prueba en http://${host}:${port} (${scenario})`)
})
