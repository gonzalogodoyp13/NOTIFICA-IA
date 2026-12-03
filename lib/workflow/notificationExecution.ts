import { asJsonObject, getString } from '@/lib/utils/json'

export function hasNotificationExecutionDate(input: unknown): boolean {
  const meta = asJsonObject(input)
  return Boolean(
    getString(asJsonObject(meta?.ejecucion)?.fecha)?.trim() ||
    getString(meta?.fechaEjecucion)?.trim()
  )
}
