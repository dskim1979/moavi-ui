import type { AggregatedStorage } from '@/lib/proxmox/storage'
import { filterStorages, type StorageFilterCriteria } from '@/lib/storage/filterStorages'
import type { StorageOverviewInfo } from './observations'

type Source = AggregatedStorage & { overview?: StorageOverviewInfo }

function inferShared(row: Source) {
  const info = row.overview
  if (row.shared || row.type !== 'lvm' || !info?.vgname) return false
  const nodes = new Set(info.clusterNodes)
  const size = info.observations[0]?.total
  return nodes.size >= 2 && size > 0 && info.observations.length === nodes.size &&
    info.observations.every(o => nodes.delete(o.node) && o.vgname === info.vgname && o.total === size)
}

function backingPath(row: Source, index: Map<string, Source>) {
  const base = row.overview?.base
  if (row.type !== 'lvm' || !base) return
  const [name, ...parts] = base.split(':')
  const path = index.get(row.connId + ':' + name)
  if (!path || !['iscsi', 'iscsidirect'].includes(path.type)) return

  // PVE volume ID: storage:channel.target.lun.scsi-WWID or ...dm-uuid-mpath-WWID.
  // Do not use a portal, device alias, VG or size as a physical identity.
  const volume = parts.join(':')
  const lun = /^\d+\.\d+\.(\d+)\./.exec(volume)?.[1]
  const wwid = /\.(?:scsi|dm-uuid-mpath)-((?:0x)?[a-f0-9]{16,})$/i.exec(volume)?.[1]?.toLowerCase().replace(/^0x/, '')
  const target = path.overview?.target
  const iqn = target && /^iqn\.\d{4}-\d{2}\.\S+$/i.test(target) ? target.toLowerCase() : null
  const key = wwid ? 'wwid:' + wwid : iqn && lun ? iqn + '/' + lun : null
  return { id: path.id, name, target, portal: path.overview?.portal, lun, wwid, key }
}

export function overviewRows(data: Source[]) {
  const index = new Map(data.map(s => [s.connId + ':' + s.storage, s]))
  const hidden = new Set<string>()
  const rows = data.map(s => {
    const backing = backingPath(s, index)
    if (backing) hidden.add(backing.id)
    const inferred = inferShared(s)
    const observations = s.overview?.observations ?? (s.nodeBreakdown ?? []).map(n => ({
      ...n, vgname: null, status: null,
    }))
    const { used, total } = inferred ? observations[0] : s
    const unlimited = s.type === 'nfs' && total >= 2 ** 55
    const rate = !unlimited && total > 0 ? used / total * 100 : null
    return {
      ...s, backing, inferred, observations, unlimited, rate,
      shared: s.shared || inferred, originalShared: s.shared,
      used, total, free: Math.max(0, total - used),
      allNodes: s.allNodes ?? (s.node ? [s.node] : []),
    }
  })
  return rows.filter(r => !hidden.has(r.id))
}

export type StorageRow = ReturnType<typeof overviewRows>[number]

export function visibleRows(rows: StorageRow[], criteria: StorageFilterCriteria) {
  const scope = filterStorages(rows, { ...criteria, query: '' })
  const q = criteria.query.trim().toLowerCase()
  if (!q) return scope
  return scope.filter(r => [
    r.storage, r.connName, r.connectionName, r.tenantName, r.type, ...r.allNodes,
    r.overview?.vgname, r.overview?.base, r.overview?.target, r.overview?.portal,
    r.backing?.name, r.backing?.target, r.backing?.portal,
  ].some(v => v?.toLowerCase().includes(q)))
}

export function capacity(rows: StorageRow[]) {
  let used = 0, total = 0
  for (const r of rows) {
    used += r.used
    total += r.total
  }
  return { used, total, rate: total > 0 ? used / total * 100 : null }
}

// Choose the same representative after sorting, regardless of response order.
// Called *after* filtering, also independently for each cluster card.
export function summarize(rows: StorageRow[]) {
  const owners = new Map<string, StorageRow>()
  const duplicates = new Map<string, StorageRow>()
  const paths = new Set<string>()
  let shared = 0, unlimited = 0
  for (const r of rows) {
    if (r.shared) shared++
    if (r.unlimited) unlimited++
    if (r.backing) paths.add(r.backing.id)
    const key = r.backing?.key
    if (!r.shared || !key || !(r.total > 0)) continue
    const prior = owners.get(key)
    if (!prior || r.id < prior.id) owners.set(key, r)
  }
  const counted = rows.filter(r => {
    if (r.unlimited || !(r.total > 0)) return false
    const owner = r.shared && r.backing?.key && owners.get(r.backing.key)
    if (!owner || owner.id === r.id) return true
    duplicates.set(r.id, owner)
    return false
  })
  return {
    shared, local: rows.length - shared, unlimited, paths: paths.size, counted, duplicates,
    ...capacity(counted),
  }
}

export type Summary = ReturnType<typeof summarize>
