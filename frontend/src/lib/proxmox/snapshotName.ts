// Proxmox checks a snapshot name against `pve-snapshot-name`: a configid
// (a letter first, then letters, digits, `_` or `-`) of at most 40 characters,
// and "current" is reserved for the live state. Anything else comes back from
// PVE as an English "invalid format" error, so the forms and the API route
// check it first.

export const SNAPSHOT_NAME_RE = /^[A-Za-z][A-Za-z0-9_-]{1,39}$/

export const MAX_SNAPSHOT_NAME = 40

export type SnapshotNameError = 'shape' | 'reserved'

/** null when PVE accepts `name`; an empty name counts as acceptable (the form keeps its button off). */
export function snapshotNameError(name: string): SnapshotNameError | null {
  if (!name) return null
  if (!SNAPSHOT_NAME_RE.test(name)) return 'shape'
  if (name.toLowerCase() === 'current') return 'reserved'

  return null
}

/** What the name field keeps of a typed value: only the characters PVE allows, at most 40. */
export function filterSnapshotNameInput(value: string): string {
  return value.replaceAll(/[^a-zA-Z0-9_-]/g, '').slice(0, MAX_SNAPSHOT_NAME)
}

/** Server codes of POST /api/v1/guests/[vmid]/snapshots that carry a translated message. */
export const SNAPSHOT_ERROR_KEYS: Record<string, string> = {
  SNAPSHOT_NAME_REQUIRED: 'inventory.snapshotNameRequired',
  SNAPSHOT_NAME_INVALID: 'inventory.snapshotNameInvalid',
  SNAPSHOT_NAME_RESERVED: 'inventory.snapshotNameReserved',
  QUOTA_EXCEEDED: 'inventory.snapshotQuotaExceeded',
}

/**
 * The message a failed snapshot creation shows: a known server code in the
 * user's language, otherwise a translated lead-in with the server's text.
 */
export function snapshotCreateErrorMessage(
  t: (key: string, values?: Record<string, string | number>) => string,
  body: { error?: unknown; code?: unknown } | null | undefined,
  name: string,
  status?: number,
): string {
  const code = typeof body?.code === 'string' ? body.code : ''

  if (code && SNAPSHOT_ERROR_KEYS[code]) return t(SNAPSHOT_ERROR_KEYS[code])

  const detail = typeof body?.error === 'string' && body.error ? body.error : (status ? `HTTP ${status}` : '')
  const lead = t('inventory.snapshotCreateFailed', { name })

  return detail ? `${lead}: ${detail}` : lead
}
