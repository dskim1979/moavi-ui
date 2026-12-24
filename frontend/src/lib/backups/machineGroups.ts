/** Client-safe grouping for browsing PBS history, including file-level host backups.
 * A PBS connection is the outer scope; names are labels, never identity.
 * Keep original rows intact so every action receives the exact restore point.
 */
export function groupBackupMachines<T extends {
  datastore: string; namespace: string; backupType: string; backupId: string
  vmName: string; backupTime: number
}>(backups: T[]) {
  const buckets = new Map<string, T[]>()
  for (const backup of backups) {
    const key = JSON.stringify([backup.datastore, backup.namespace || '', backup.backupType, backup.backupId])
    const points = buckets.get(key) || []
    points.push(backup)
    buckets.set(key, points)
  }
  return Array.from(buckets, ([key, points]) => {
    points.sort((a, b) => b.backupTime - a.backupTime)
    const vmName = points.find(point => point.vmName?.trim())?.vmName || ''
    return { key, vmName, points, latest: points[0] }
  }).sort((a, b) =>
    (a.vmName || a.latest.backupId).localeCompare(b.vmName || b.latest.backupId, undefined, { numeric: true }) ||
    a.key.localeCompare(b.key)
  )
}

// Machine sort for the grouped table: applied to every machine before the page
// is cut, so a sort header orders the whole list and not only the page shown.
// Unknown fields keep the default order (name, then id).
const MACHINE_SORT_FIELDS = new Set(['vmName', 'backupId', 'backupType', 'datastore', 'namespace', 'vdc'])

export function sortMachineGroups<G extends { key: string; vmName: string; latest: Record<string, any> }>(
  groups: G[],
  field: string | null,
  dir: string | null,
  bindings: Array<{ datastore: string; namespace: string; vdcName: string }> = [],
): G[] {
  if (!field || !MACHINE_SORT_FIELDS.has(field)) return groups
  const vdc = new Map(bindings.map(b => [`${b.datastore}|${b.namespace}`, b.vdcName]))
  const value = (g: G): unknown => {
    if (field === 'vmName') return g.vmName
    if (field === 'vdc') return vdc.get(`${g.latest.datastore}|${g.latest.namespace}`) || ''
    return g.latest[field]
  }
  const sign = dir === 'desc' ? -1 : 1
  return [...groups].sort((a, b) => {
    const av = value(a)
    const bv = value(b)
    const comparison = typeof av === 'number' && typeof bv === 'number'
      ? av - bv
      : String(av ?? '').localeCompare(String(bv ?? ''), undefined, { numeric: true })
    return sign * comparison || a.key.localeCompare(b.key)
  })
}
