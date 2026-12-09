import { browserReceptorProof, canonicalReceptorRut } from '../../lib/ojv/receptor-proof'

const publicKey = typeof __OJV_RECEPTOR_PUBLIC_KEY__ === 'string' ? __OJV_RECEPTOR_PUBLIC_KEY__ : ''
export const receptorProfileSupported = !!publicKey

export function visibleReceptorRut() {
  const headings = Array.from(document.querySelectorAll('#formMisDatos .cajaContentIzq h4'))
    .filter(node => node.getClientRects().length && getComputedStyle(node).visibility === 'visible')
  const accountHeading = headings.filter(node => /^rut\s+/i.test(node.textContent.trim()))
  return accountHeading.length === 1
    ? canonicalReceptorRut(accountHeading[0].textContent.trim().replace(/^rut\s+/i, ''))
    : null
}

export async function readReceptorProfileProof(nonce) {
  if (!receptorProfileSupported) throw Object.assign(new Error('Esta extensión no tiene habilitada la comprobación del receptor.'), { code: 'receptor' })
  const rut = visibleReceptorRut()
  if (!rut) throw Object.assign(new Error('Abre Mis Datos/Clave Poder Judicial en la pestaña OJV vinculada para comprobar el receptor.'), { code: 'receptor' })
  return browserReceptorProof(rut, nonce, publicKey)
}
