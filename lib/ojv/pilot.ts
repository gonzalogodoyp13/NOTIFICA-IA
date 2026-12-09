import { z } from 'zod'

const id = z.string().uuid()
const code = z.string().regex(/^[1-9]\d{0,8}$/)
const text = z.string().max(2048)
const screen = z.enum(['retiro','devolucion'])
const rit = z.strictObject({ letter: z.string().regex(/^[A-Z]$/), number: z.string().regex(/^\d{1,10}$/), year: z.string().regex(/^\d{4}$/) })
const dates = z.strictObject({ from: z.iso.date(), to: z.iso.date() }).refine(x => x.from <= x.to)
const filters = { court: code, tribunal: code }
export const pilotRequest = z.discriminatedUnion('op', [
  z.strictObject({ op: z.literal('catalog'), screen, court: code.optional() }),
  z.strictObject({ op: z.literal('lookup'), ...filters, rit }),
  z.strictObject({ op: z.literal('returns'), ...filters, status: z.enum(['Pendientes','Realizadas']), query: z.union([rit, dates]) }),
  z.strictObject({ op: z.enum(['book','detail','mobile','page','back','history']), id }),
])
const option = z.strictObject({ id: text, label: text })
const options = z.array(option).max(1000)
const event = z.strictObject({ cause: text, ruc: text, created: text, opened: text })
const record = z.strictObject({ id, rit: text, court: text, book: text, opened: text, caption: text, mobile: z.boolean() })
export const pilotResult = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('history'), groups: z.array(z.string().max(16000)) }),
  z.strictObject({ kind: z.literal('catalog'), courts: options, tribunals: options }),
  z.strictObject({ kind: z.literal('case'), rit: text, ruc: text, court: text, caption: text, opened: text,
    books: options, selected: text, warning: text, history: z.array(text), expand: id.nullable(),
    parties: z.array(z.strictObject({ id, name: text, choices: options })) }),
  z.strictObject({ kind: z.literal('list'), rows: z.array(record), pages: options, page: text.optional() }),
  z.strictObject({ kind: z.literal('events'), events: z.array(event) }),
  z.strictObject({ kind: z.literal('detail'), back: id, record, rows: z.array(z.strictObject({
    party: text, action: text, diligence: text, outcomes: options, current: text, attachment: text, mobile: z.boolean(), document: z.boolean(),
  })) }),
])
export type Request = z.infer<typeof pilotRequest>
export type Result = z.infer<typeof pilotResult>
export type CaseResult = Extract<Result,{kind:'case'}>
// OJV retains the jsGrid page across searches, even when the next list is shorter.
// Keep only the opaque navigation handle when the user edits the search filters.
export function firstPageHandle(list: Extract<Result,{kind:'list'}>) {
  if (!list.page || list.page === '1') return undefined
  return list.pages.find(p=>p.label==='Primera')?.id ?? list.pages.find(p=>p.label==='1')?.id
}
export function selectedActions(data: CaseResult, choices: Record<string,string>) {
  return data.parties.flatMap(p => {
    const choice = p.choices.find(c => c.id === choices[p.id])
    return choice ? [{ id: p.id, name: p.name, action: choice.label }] : []
  })
}
