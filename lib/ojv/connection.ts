export type OjvConnection = {
  status: 'unconfigured' | 'connected' | 'rejected' | 'unavailable'
  maskedRut?: string
}
