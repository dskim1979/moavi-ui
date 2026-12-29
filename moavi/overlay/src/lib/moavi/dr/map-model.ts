// 사이트 복구 구성도(MoaviDrMap) 모델 만들기 — 화면 없이 테스트할 수 있게 순수 함수로
//  vmwareMapModels: VMware → Proxmox 복제 (DR API 의 groups · replicas · dashboard). XCP-ng 원본 그림은 v1.2.x 용으로 남겨 둠
//  pveMapModels   : Proxmox ↔ Proxmox 사이트 복구 (복제 상태 health.sites · 작업 jobs)
//  원본 → 대상 연결 쌍마다 모델 하나. Proxmox ↔ Proxmox 는 방향 상관없이 두 클러스터를 한 쌍으로 (양방향 그림)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/dr/ 로 복사합니다. 수정은 moavi/overlay 에서.

import type { DrMapModel, MapGroup, MapSite, MapState, MapStore, MapVm } from '@/components/moavi/enterprise/MoaviDrMap'

// ── VMware → Proxmox ─────────────────────────────────────────

export type VmwReplicaIn = {
  id: string; name: string; engine: 'vmware' | 'xcpng'; hasCopy: boolean; active: boolean
  sourceConnectionId: string; targetConnectionId?: string; targetNode: string; targetStorage: string
  diskBytes: number; lastSyncAt: string | null; lastError: string | null
  rpo: { ok: boolean; reason: string }; failover: any
  /** 복제 작업(migration job) 상태 — 'failed' 이고 안 도는 것은 남은 작업 */
  status?: string
  transfer?: { bps: number | null } | null
  recent?: Array<{ ok: boolean; bps: number | null }>
  points?: unknown[]
}
export type VmwGroupIn = {
  id: string; name: string; members: Array<{ jobId: string; replica: VmwReplicaIn | null }>
  lastSyncAt: string | null
  policy?: { points?: { keep: number } | null; quiesce?: boolean } | null
  policyText?: { replicaSchedule: string | null }
}
export type VmwSiteIn = { cluster_id: string; name: string; role: string; platform?: string; node_count: number }
export type VmwMapIn = {
  sites?: Record<string, { location: string | null; host: string; hosts?: number | null }>
  stores?: Record<string, { source: Array<{ name: string; usedPct: number | null }>; target: Array<{ name: string; type: string; usedPct: number | null }> }>
  latencyMs?: Record<string, number>
}

const ENGINE_OF: Record<string, string> = { zfspool: 'zfs', rbd: 'rbd', lvmthin: 'lvmthin', lvm: 'lvm' }
const STORAGE_NAME: Record<string, string> = { zfspool: 'ZFS', lvmthin: 'LVM-thin', lvm: 'LVM', rbd: 'Ceph RBD', dir: 'Directory', nfs: 'NFS', cifs: 'SMB' }

export function replicaState(r: VmwReplicaIn): MapState {
  if (r.failover) return 'idle'
  if (r.rpo.reason === 'error') return 'bad'
  if (r.transfer || !r.hasCopy) return 'sync'
  if (!r.rpo.ok) return 'warn'
  return 'ok'
}

/** 최근 전송 속도(바이트/초): 지금 복사 중이면 그 합, 아니면 최근 성공한 복제들의 평균 */
export function recentBps(rs: VmwReplicaIn[]): number | null {
  const live = rs.map(r => r.transfer?.bps ?? 0).filter(b => b > 0)
  if (live.length) return live.reduce((a, b) => a + b, 0)
  const past = rs.flatMap(r => (r.recent ?? []).filter(x => x.ok && (x.bps ?? 0) > 0).slice(0, 3).map(x => x.bps as number))
  return past.length ? past.reduce((a, b) => a + b, 0) / past.length : null
}

function uniqStores(list: MapStore[]): MapStore[] {
  const seen = new Map<string, MapStore>()
  for (const s of list) if (!seen.has(s.name)) seen.set(s.name, s)
  return [...seen.values()]
}

export function vmwareMapModels(a: {
  groups: VmwGroupIn[]; replicas: VmwReplicaIn[]; sites: VmwSiteIn[]; map?: VmwMapIn | null; ko: boolean
  onOpenGroup?: (id: string) => void; ungroupedName: string
}): DrMapModel[] {
  const { ko } = a
  const live = a.replicas.filter(r => r.active || r.failover)
  const tgtName = (x: { name: string; type: string }) => `${x.name}${STORAGE_NAME[x.type] ? ` · ${STORAGE_NAME[x.type]}` : ''}`
  // VM 마다 원본 데이터스토어 → 대상 저장소 (구성도의 저장소끼리 선)
  const vmOf = (r: VmwReplicaIn): MapVm => {
    const st = a.map?.stores?.[r.id]
    return {
      id: r.id, name: r.name, state: replicaState(r), bytes: r.diskBytes, lastSyncAt: r.lastSyncAt,
      storeA: st?.source?.[0]?.name ?? null, storeB: st?.target?.[0] ? tgtName(st.target[0]) : (r.targetStorage || null),
    }
  }
  const pairKey = (r: VmwReplicaIn) => `${r.sourceConnectionId}::${r.targetConnectionId ?? ''}`
  const pairs = [...new Set(live.map(pairKey))]
  return pairs.map(key => {
    const [src, tgt] = key.split('::')
    const inPair = live.filter(r => pairKey(r) === key)
    const ids = new Set(inPair.map(r => r.id))
    const grouped = new Set<string>()
    const groups: MapGroup[] = []
    for (const g of a.groups) {
      const rs = g.members.map(m => m.replica).filter((r): r is VmwReplicaIn => !!r && ids.has(r.id))
      if (!rs.length) continue
      rs.forEach(r => grouped.add(r.id))
      groups.push({
        id: g.id, name: g.name, home: rs.every(r => r.failover) ? 'b' : 'a', source: 'a', vms: rs.map(vmOf),
        lastSyncAt: rs.map(r => r.lastSyncAt).filter((x): x is string => !!x).sort()[0] ?? null,
        onOpen: a.onOpenGroup ? () => a.onOpenGroup!(g.id) : undefined,
      })
    }
    const restAll = inPair.filter(r => !grouped.has(r.id))
    // MOAVI: 실패하고 남은 예전 작업(같은 VM 을 지금 다른 작업이 복제 중)은 카드 상태 · 마지막 복제 계산에서 뺌
    //  — 예전엔 이것 하나로 정상 복제까지 '멈춤 · n일' 로 보였음. 대신 이름에 '정리 필요 n' 을 붙임
    const leftover = (r: VmwReplicaIn) => !r.active && r.status === 'failed' && restAll.some(o => o.id !== r.id && o.active && o.name === r.name)
    const left = restAll.filter(leftover)
    const rest = left.length < restAll.length ? restAll.filter(r => !leftover(r)) : restAll
    if (rest.length) groups.push({
      id: '_ungrouped', name: left.length && rest !== restAll ? `${a.ungroupedName} · ${ko ? `정리 필요 ${left.length}` : `${left.length} to clean up`}` : a.ungroupedName,
      home: 'a', source: 'a', vms: rest.map(vmOf), lastSyncAt: rest.map(r => r.lastSyncAt).filter((x): x is string => !!x).sort()[0] ?? null,
    })
    const s = a.sites.find(x => x.cluster_id === src)
    const t = a.sites.find(x => x.cluster_id === tgt)
    const xcp = inPair.every(r => r.engine === 'xcpng')
    const ms = a.map?.sites ?? {}
    const hosts = ms[src]?.hosts ?? s?.node_count ?? null
    const siteA: MapSite = {
      name: s?.name || '—', location: ms[src]?.location ?? null, product: xcp ? 'Citrix XenServer' : 'VMware vSphere', host: ms[src]?.host || null,
      engine: xcp ? (ko ? 'XAPI 내보내기' : 'XAPI export') : (ko ? 'CBT 읽기 · VDDK' : 'CBT reads · VDDK'),
      facts: xcp ? [hosts ? (ko ? `호스트 ${hosts}대` : `${hosts} hosts`) : 'Citrix XenServer', ko ? '스토리지 저장소' : 'Storage repositories']
        : [ko ? 'vCenter · ESXi' : 'vCenter · ESXi', hosts ? (ko ? `ESXi ${hosts}대` : `${hosts} ESXi hosts`) : null, ko ? 'VMFS 데이터스토어' : 'VMFS datastores', 'VMware Tools'].filter((x): x is string => !!x),
      nodes: hosts,
    }
    const targetStores = uniqStores(inPair.flatMap(r => (a.map?.stores?.[r.id]?.target ?? [{ name: r.targetStorage, type: '', usedPct: null }])
      .map(x => ({ name: tgtName(x), usedPct: x.usedPct, engine: ENGINE_OF[x.type] ?? null }))))
    const nodes = [...new Set(inPair.map(r => r.targetNode))]
    const siteB: MapSite = {
      name: t?.name || '—', location: ms[tgt]?.location ?? null, product: 'Proxmox VE', host: ms[tgt]?.host || null,
      engine: ko ? '받는 쪽 · 복구 지점' : 'receiver · recovery points',
      facts: [t?.node_count ? (ko ? `Proxmox VE ${t.node_count}노드` : `Proxmox VE · ${t.node_count} nodes`) : 'Proxmox VE', ko ? `대상 노드 ${nodes.join(', ')}` : `target ${nodes.join(', ')}`, ko ? '네트워크 매핑 · 게스트 에이전트' : 'network map · guest agent'],
      nodes: t?.node_count ?? null,
    }
    const sourceStores = uniqStores(inPair.flatMap(r => a.map?.stores?.[r.id]?.source ?? []).map(x => ({ name: x.name, usedPct: x.usedPct })))
    const pg = a.groups.filter(g => groups.some(x => x.id === g.id))
    const scheds = [...new Set(pg.map(g => g.policyText?.replicaSchedule).filter((x): x is string => !!x))]
    const keep = Math.max(0, ...pg.map(g => g.policy?.points?.keep ?? 0))
    const quiesce = pg.some(g => g.policy?.quiesce)
    const method = [
      `${xcp ? (ko ? '변경분' : 'Deltas') : (ko ? 'CBT 변경분' : 'CBT deltas')}${scheds.length ? ` · ${scheds.slice(0, 2).join(', ')}${scheds.length > 2 ? ' …' : ''}` : ''}`,
      [keep ? (ko ? `복구 지점 ${keep}개` : `${keep} recovery points`) : null, quiesce ? (ko ? '앱 일관성' : 'app-consistent') : null].filter(Boolean).join(' · '),
    ].filter(Boolean)
    return {
      a: siteA, b: siteB, groups, storesA: sourceStores, storesB: targetStores,
      linkA: xcp ? 'XAPI · HTTPS' : 'VDDK · NBD', linkB: ko ? '로컬 저장소' : 'local storage', method,
      latencyMs: a.map?.latencyMs?.[tgt] ?? null, bps: recentBps(inPair),
    }
  })
}

// ── Proxmox ↔ Proxmox ─────────────────────────────────────────────────

export type PveJobIn = {
  id: string; name: string; vm_ids: number[]; vm_names?: string[]; source_cluster: string; target_cluster: string; target_pool: string
  storage_engine: string; target_node?: string; status: string; last_sync?: string | null; rpo_target: number; throughput_bps: number
  schedule?: string; snapshot_keep_target?: number
}
export type PveSiteIn = { cluster_id: string; name: string; role: string; node_count: number; vm_count: number }

const ENGINE_NAME: Record<string, string> = { rbd: 'Ceph RBD', zfs: 'ZFS', lvmthin: 'LVM-thin', lvm: 'LVM' }

/** 연결의 저장소 한 줄 (connections/{id}/storage) — 쓰는 칸만 */
export interface PveStorageIn {
  storage: string; type: string; pool?: string | null; node?: string; nodes?: string[]; shared?: boolean; enabled?: boolean
  usedPct?: number; total?: number
}

export function pveJobState(j: PveJobIn, now = Date.now()): MapState {
  // 페일오버됨: DR 에서 운영 중 — 이 방향 복제는 멈춤 (카드는 화살표를 반대로, 상태는 '장애 전환됨')
  if (j.status === 'failed_over') return 'warn'
  if (j.status === 'error') return 'bad'
  if (j.status === 'syncing') return 'sync'
  if (j.status === 'paused') return 'idle'
  if (j.status === 'partial' || j.status === 'no_match') return 'warn'
  if (!j.last_sync) return j.status === 'pending' ? 'sync' : 'warn'
  if (j.rpo_target > 0 && (now - Date.parse(j.last_sync)) / 1000 > j.rpo_target * 2) return 'warn'
  return 'ok'
}

/** 작업 이름은 만들 때 비울 수 있음 — 비었으면 VM 이름으로 */
export function jobLabel(j: PveJobIn): string {
  const vms = j.vm_names?.length ? j.vm_names : j.vm_ids.map(id => `VM ${id}`)

  return j.name || [vms.slice(0, 2).join(', '), vms.length > 2 ? `+${vms.length - 2}` : ''].filter(Boolean).join(' ') || '—'
}

export function pveMapModels(a: {
  sites: PveSiteIn[]; jobs: PveJobIn[]; locations?: Record<string, string | null>; hosts?: Record<string, string>
  vmNamesByConn?: Record<string, Record<number, string>>; latencyMs?: number; ko: boolean; onOpenJob?: (id: string) => void
  /** 클러스터별 저장소 (GET /api/v1/connections/{id}/storage 의 data) — 사용률. 없으면 사용률 비움 */
  storage?: Record<string, PveStorageIn[]>
}): DrMapModel[] {
  const { ko } = a
  // 대상: 대상 풀(저장소 이름 또는 Ceph 풀) · 노드, 원본: 같은 종류 저장소가 하나뿐일 때만 (어느 것인지 모르면 비움)
  const kind = (engine: string) => (engine === 'zfs' ? 'zfspool' : engine)
  const onNode = (x: PveStorageIn, node?: string | null) => !node || x.shared || x.node === node || (x.nodes ?? []).includes(node)
  const pct = (x: PveStorageIn | undefined) => (x && Number(x.total) > 0 && Number.isFinite(Number(x.usedPct)) ? Number(x.usedPct) : null)
  const dstUse = (j: PveJobIn) => pct((a.storage?.[j.target_cluster] ?? []).find(x => (x.storage === j.target_pool || x.pool === j.target_pool) && onNode(x, j.target_node)))
  const srcUse = (cluster: string, engine: string) => {
    const same = (a.storage?.[cluster] ?? []).filter(x => x.type === kind(engine) && x.enabled !== false)
    const names = [...new Set(same.map(x => x.storage))]
    return names.length === 1 ? pct(same.find(x => x.shared) ?? same[0]) : null
  }
  const site = (id: string) => a.sites.find(s => s.cluster_id === id)
  // 방향 상관없이 두 클러스터를 한 쌍으로 — 주 사이트를 왼쪽(A)에
  const pairOf = (j: PveJobIn) => {
    const [x, y] = [j.source_cluster, j.target_cluster]
    const xFirst = site(x)?.role === 'primary' || (site(y)?.role !== 'primary' && x < y)
    return xFirst ? [x, y] : [y, x]
  }
  const keys = [...new Set(a.jobs.filter(j => j.source_cluster && j.target_cluster).map(j => pairOf(j).join('::')))]
  return keys.map(key => {
    const [ca, cb] = key.split('::')
    const jobs = a.jobs.filter(j => pairOf(j).join('::') === key)
    const groups: MapGroup[] = jobs.map(j => {
      const st = pveJobState(j)
      const names = a.vmNamesByConn?.[j.source_cluster] ?? {}
      // 보내는 쪽은 엔진 이름, 받는 쪽은 대상 풀 · 노드 — 아래 stores() 와 같은 이름
      const srcStore = ENGINE_NAME[j.storage_engine] ?? j.storage_engine
      const dstStore = [j.target_pool, j.target_node].filter(Boolean).join(' · ')
      const onA = j.source_cluster === ca
      return {
        // home = 지금 운영 중인 쪽 (페일오버되면 대상), source = 원래 원본
        id: j.id, name: jobLabel(j), home: ((j.source_cluster === ca) !== (j.status === 'failed_over')) ? 'a' : 'b', source: j.source_cluster === ca ? 'a' : 'b', state: st, lastSyncAt: j.last_sync ?? null,
        vms: j.vm_ids.map((id, i) => ({ id: `${j.id}/${id}`, name: names[id] ?? j.vm_names?.[i] ?? `VM ${id}`, state: st, lastSyncAt: j.last_sync ?? null, storeA: onA ? srcStore : dstStore, storeB: onA ? dstStore : srcStore })),
        onOpen: a.onOpenJob ? () => a.onOpenJob!(j.id) : undefined,
      }
    })
    const engines = (side: string) => [...new Set(jobs.map(j => ENGINE_NAME[j.storage_engine] ?? j.storage_engine))].join(' · ') || (side ? '' : '')
    const mk = (id: string): MapSite => {
      const s = site(id)
      return {
        name: s?.name || '—', location: a.locations?.[id] ?? null, product: 'Proxmox VE', host: a.hosts?.[id] ?? null,
        engine: jobs.some(j => j.source_cluster === id) && jobs.some(j => j.target_cluster === id) ? (ko ? '보내기 · 받기' : 'send · receive')
          : jobs.some(j => j.source_cluster === id) ? (ko ? `${engines(id)} 증분 보내기` : `${engines(id)} incremental send`) : (ko ? '받는 쪽 · 스냅샷' : 'receiver · snapshots'),
        facts: [s ? (ko ? `노드 ${s.node_count}개` : `${s.node_count} nodes`) : null, s ? (ko ? `VM ${s.vm_count}대` : `${s.vm_count} VMs`) : null, engines(id), ko ? '네트워크 매핑' : 'network map'].filter((x): x is string => !!x),
        nodes: s?.node_count ?? null,
      }
    }
    // 받는 쪽: 대상 풀 · 노드 (엔진 그림), 보내는 쪽: 엔진 이름
    const stores = (id: string): MapStore[] => {
      const out = new Map<string, MapStore>()
      for (const j of jobs.filter(x => x.target_cluster === id)) {
        const name = [j.target_pool, j.target_node].filter(Boolean).join(' · ')
        if (!out.has(name)) out.set(name, { name, usedPct: dstUse(j), engine: j.storage_engine })
      }
      for (const j of jobs.filter(x => x.source_cluster === id)) {
        const name = ENGINE_NAME[j.storage_engine] ?? j.storage_engine
        if (![...out.values()].some(s => s.engine === j.storage_engine)) out.set(name, { name, usedPct: srcUse(id, j.storage_engine), engine: j.storage_engine })
      }
      return [...out.values()]
    }
    const scheds = [...new Set(jobs.map(j => j.schedule).filter((x): x is string => !!x))]
    const keep = Math.max(0, ...jobs.map(j => j.snapshot_keep_target ?? 0))
    const bps = jobs.filter(j => j.status === 'syncing').reduce((s, j) => s + (j.throughput_bps || 0) / 8, 0)
    return {
      a: mk(ca), b: mk(cb), groups, storesA: stores(ca), storesB: stores(cb),
      linkA: ko ? '로컬 저장소' : 'local storage', linkB: ko ? '로컬 저장소' : 'local storage',
      method: [`${[...new Set(jobs.map(j => ENGINE_NAME[j.storage_engine] ?? j.storage_engine))].join(' · ')} ${ko ? '증분' : 'incremental'}${scheds.length ? ` · ${scheds.slice(0, 2).join(', ')}` : ''}`, keep ? (ko ? `대상 스냅샷 ${keep}개` : `${keep} target snapshots`) : ''].filter(Boolean),
      latencyMs: a.latencyMs || null, bps: bps || null,
    }
  })
}
