// Preserve the inputs that aggregateStorage intentionally collapses. Only expose
// the configuration fields used by the overview, never the complete PVE config.
type Observation = {
  node: string
  vgname: string | null
  used: number
  total: number
  status: string | null
  vgUuid?: string
  wwid?: string
}

export type StorageOverviewInfo = {
  base: string | null
  vgname: string | null
  portal: string | null
  target: string | null
  clusterNodes: string[]
  observations: Observation[]
}

const field = (v: unknown) => typeof v === 'string' && v.trim() ? v.trim() : null

export function collectStorageInfo(
  index: Map<string, StorageOverviewInfo>,
  connId: string,
  resources: Record<string, unknown>[],
  configs: Map<string, Record<string, unknown>>
) {
  const nodes = resources.filter(r => r?.type === 'node').map(r => field(r.node))
  const clusterNodes = nodes.every(Boolean) ? [...new Set(nodes)] : []
  for (const r of resources) {
    if (r?.type !== 'storage' || typeof r.storage !== 'string') continue
    const key = connId + ':' + r.storage
    const cfg = configs.get(r.storage) || {}
    const vgname = field(cfg.vgname)
    const info = index.get(key) ?? {
      base: field(cfg.base), vgname, portal: field(cfg.portal), target: field(cfg.target),
      clusterNodes, observations: [],
    }
    const vgUuid = field(r.vg_uuid)
    const wwid = field(r.wwid)
    info.observations.push({
      ...(vgUuid && { vgUuid }), ...(wwid && { wwid }),
      node: field(r.node) ?? '', vgname: field(r.vgname) ?? vgname,
      used: Number(r.disk || 0), total: Number(r.maxdisk || 0), status: field(r.status),
    })
    index.set(key, info)
  }
}
