import { browserRetiroDigest, sha256Text, verifyDispatchTicket } from '../../lib/ojv/retiro-dispatch'
import { readReceptorProfileProof, receptorProfileSupported, visibleReceptorRut } from './receptor-profile'

const publicKey = typeof __OJV_RETIRO_DISPATCH_PUBLIC_KEY__ === 'string' ? __OJV_RETIRO_DISPATCH_PUBLIC_KEY__ : ''
export const retiroDispatchSupported = !!publicKey && receptorProfileSupported
export const retiroDesktopMode = typeof __OJV_NATIVE_CONFIRM_ENABLED__ !== 'undefined' && __OJV_NATIVE_CONFIRM_ENABLED__
const question = '¿Está seguro que desea efectuar el retiro?'

export function createRetiroDispatch({ capture, reopen, changed, gridRows, field, visible, label, choose, fail, requirePair, clickDesktop, verifyPending }) {
  let pending
  const shown = (root, query) => Array.from(root.querySelectorAll(query)).filter(visible)
  const unique = values => values.length === 1 ? values[0] : fail('OJV no mostró un control inequívoco para este retiro.')
  const namedLink = text => shown(document, 'a').filter(node => label(node) === text)
  const modals = () => shown(document, '.swal2-popup,.sweet-alert,[role="alertdialog"],.modal.show,.modal.in')
    .filter((node, index, list) => !list.some((other, otherIndex) => otherIndex !== index && node.contains(other)))
  const successDialogs = () => modals().filter(node => /^Retiro exitoso\b/i.test(label(node)))
  const savedRows = () => gridRows(field('gridRet')).map(row => ({
    row, party: label(row.cells[0]), action: label(row.cells[1]), editing: !!row.querySelector('td:nth-child(2) select'),
  }))
  const rowFor = party => unique(savedRows().filter(row => row.party === party))

  async function openProfile() {
    if (!visibleReceptorRut()) await changed(
      () => unique(namedLink('Mis Datos/Clave Poder Judicial')).click(), () => !!visibleReceptorRut(),
    )
    return visibleReceptorRut() || fail('No se pudo identificar al receptor en la sesión OJV abierta.')
  }

  async function saveAssignments(review, assertTarget, assertPair, setStep) {
    const rows = savedRows()
    if (rows.some(row => row.editing || row.action) ||
      review.assignments.some(item => rows.filter(row => row.party === item.party).length !== 1)) {
      fail('OJV ya contiene selecciones o litigantes ambiguos. Vuelve a consultar antes de reintentar.')
    }
    const expected = new Map()
    function assertSaved() {
      assertTarget()
      const current = savedRows()
      if (current.length !== rows.length || current.some((row, index) =>
        row.party !== rows[index].party || row.editing || row.action !== (expected.get(row.party) || ''))) {
        fail('Las selecciones guardadas en OJV no coinciden con la revisión.')
      }
    }
    for (const item of review.assignments) {
      setStep('open-editor')
      await assertPair()
      assertSaved()
      const edit = unique(shown(rowFor(item.party).row, '.jsgrid-edit-button[title="Editar"]'))
      const editSelect = () => shown(rowFor(item.party).row, 'td:nth-child(2) select')
      await changed(() => edit.click(), () => editSelect().length === 1)
      assertTarget()
      const select = unique(editSelect())
      setStep('select-action')
      const option = unique(Array.from(select.options).filter(option =>
        option.value && !option.disabled && label(option) === item.action))
      choose(select, option.value)
      setStep('save-action')
      const save = unique(shown(rowFor(item.party).row, '.jsgrid-update-button'))
      await assertPair()
      assertTarget()
      if (unique(editSelect()) !== select || select.value !== option.value ||
        !shown(rowFor(item.party).row, '.jsgrid-update-button').includes(save) || save.disabled) fail()
      await changed(() => save.click(), () => {
        const row = rowFor(item.party)
        return !row.editing && row.action === item.action
      })
      expected.set(item.party, item.action)
    }
    assertSaved()
    return assertSaved
  }

  async function observeManualConfirmation({ dialog, confirm, assertSaved, announce, deadline, setStep }) {
    let confirmedAt
    function recordClick(event) {
      if (!event.isTrusted || !confirm.contains(event.target) || confirmedAt !== undefined) return
      try { assertSaved() } catch { return }
      if (!modals().includes(dialog) || !visible(confirm) || confirm.disabled) return
      confirmedAt = Date.now()
      setStep('read-success')
    }

    document.addEventListener('click', recordClick, true)
    try {
      await announce()
      while (true) {
        if (confirmedAt !== undefined) {
          if (successDialogs().length) return
          if (Date.now() >= confirmedAt + 11_000) fail()
        } else if (Date.now() >= deadline || !modals().includes(dialog)) {
          fail()
        }
        await new Promise(resolve => setTimeout(resolve, 150))
      }
    } finally {
      document.removeEventListener('click', recordClick, true)
    }
  }

  return {
    reset() { pending = undefined },
    async dispatch(request, client) {
      if (!retiroDispatchSupported || !client) fail('El envío de retiros no está habilitado en esta extensión.')
      if (request.action === 'retirarStart') {
        pending = undefined
        const target = capture(client, request.snapshot)
        if (savedRows().some(row => row.editing || row.action)) fail('Retiro OJV ya tiene selecciones o una fila abierta.')
        const digest = await browserRetiroDigest(request.snapshot)
        pending = { id: request.id, context: crypto.randomUUID(), client, review: request.snapshot, target, digest }
        return { context: pending.context }
      }
      const attempt = pending
      const identity = request.action === 'retirarAssist' ? request.ticket.claims : request
      if (!attempt || attempt.client !== client || attempt.id !== identity.id || attempt.context !== identity.context) fail()
      if (request.action === 'retirarProof') {
        const rut = await openProfile()
        const proof = await readReceptorProfileProof(request.nonce)
        if (rut !== visibleReceptorRut()) fail('Cambió la sesión OJV.')
        if (request.phase === 'prepare') {
          attempt.rut = rut
          attempt.proofDigest = undefined
        } else {
          if (rut !== attempt.rut) fail('Cambió el receptor OJV.')
          attempt.proofDigest = await sha256Text(proof.proof)
        }
        return proof
      }

      const { ticket } = request
      pending = undefined
      let step = 'verify-ticket'
      const setStep = value => { step = value }
      try {
        if (!attempt.proofDigest || attempt.proofDigest !== ticket.claims.proofDigest || attempt.digest !== ticket.claims.digest ||
          attempt.rut !== visibleReceptorRut() || !await verifyDispatchTicket(ticket, publicKey)) fail('La autorización del retiro ya no es válida.')

        const assertFresh = () => {
          if (ticket.claims.expiresAt <= Date.now()) fail('La autorización del retiro venció.')
        }
        const assertPair = () => requirePair(client)
        step = 'verify-pair'
        await assertPair()
        step = 'reopen-case'
        const assertTarget = await reopen(attempt.target, client)
        step = 'check-assignments'
        const assertSaved = await saveAssignments(attempt.review, () => {
          assertFresh()
          assertTarget()
        }, assertPair, setStep)
        step = 'open-confirmation'
        assertSaved()
        assertFresh()
        const trigger = field('retirar')
        if (!visible(trigger) || label(trigger) !== 'Retirar' || trigger.disabled || modals().length) fail()
        await changed(() => trigger.click(), () => modals().some(node => label(node).includes(question)))
        const dialog = unique(modals().filter(node => label(node).includes(question)))
        const buttons = text => shown(dialog, 'button').filter(node => label(node) === text && !node.disabled)
        const confirm = unique(buttons('Retirar'))
        unique(buttons('Cancelar'))
        step = 'check-confirmation'
        await assertPair()
        assertSaved()
        if (!visible(confirm) || confirm.disabled) fail()
        step = 'manual-confirmation'
        let marker
        let originalLabel
        if (clickDesktop) {
          step = 'desktop-confirmation'
          marker = crypto.randomUUID()
          originalLabel = confirm.getAttribute('aria-label')
          confirm.setAttribute('aria-label', 'Retirar · Notifica IA ' + marker)
        }
        try {
          await observeManualConfirmation({
            dialog, confirm, assertSaved, deadline: ticket.claims.expiresAt, setStep,
            announce: clickDesktop
              ? () => clickDesktop(client, marker, Math.min(ticket.claims.expiresAt, Date.now() + 10000))
              : () => requirePair(client, true),
          })
        } finally {
          if (marker) {
            if (originalLabel === null) confirm.removeAttribute('aria-label')
            else confirm.setAttribute('aria-label', originalLabel)
          }
        }
        if (!verifyPending) return { outcome: 'acknowledged' }
        let pendingVerified = false
        try {
          await assertPair()
          const success = unique(successDialogs())
          const close = unique(shown(success, 'button').filter(node => label(node) === 'OK' && !node.disabled))
          await changed(() => close.click(), () => !successDialogs().length)
          pendingVerified = await verifyPending(attempt.target, client, assertPair)
        } catch { /* OJV already acknowledged the Retiro. A read failure never retries it. */ }
        return { outcome: 'acknowledged', pendingVerified }
      } catch {
        return { outcome: 'uncertain', failedStep: step }
      }
    },
  }
}
