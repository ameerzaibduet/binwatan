const TERMINAL_STATUS_PATTERNS = [
  /\bdeliver(?:ed|y)\b/i,
  /\breturn(?:ed|ing)?\b/i,
  /return_confirm/i,
  /\bcancelled\b/i,
  /\bcanceled\b/i,
]

export function isTerminalCourierStatus(status: string | null | undefined): boolean {
  if (!status) return false
  const normalized = status.trim()
  return TERMINAL_STATUS_PATTERNS.some((pattern) => pattern.test(normalized))
}

export function getSyncCutoffIso(): string {
  const cutoff = new Date()
  cutoff.setMonth(cutoff.getMonth() - 2)
  return cutoff.toISOString()
}

export function shouldSyncOrder(order: {
  created_at?: string | null
  delivery_date?: string | null
  transaction_status?: string | null
  order_status?: string | null
}, options: { ignoreAge?: boolean } = {}): boolean {
  if (!order.created_at) return false

  if (/^\s*cancell?ed\s*$/i.test(String(order.order_status || ""))) return false

  if (!options.ignoreAge && new Date(order.created_at) < new Date(getSyncCutoffIso())) return false
  if (order.delivery_date) return false
  if (isTerminalCourierStatus(order.transaction_status)) return false

  return true
}
