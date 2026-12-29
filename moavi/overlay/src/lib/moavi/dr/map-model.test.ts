import { describe, expect, it } from 'vitest'

import { pveJobState, pveMapModels, recentBps, replicaState, vmwareMapModels, type VmwReplicaIn } from './map-model'
import { byUrgency, countVms, groupState, sideLists, worst } from '@/components/moavi/enterprise/MoaviDrMap'

const rep = (over: Partial<VmwReplicaIn> = {}): VmwReplicaIn => ({
  id: 'r1', name: 'erp-db', engine: 'vmware', hasCopy: true, active: true, sourceConnectionId: 'vc', targetConnectionId: 'pve', targetNode: 'pve01', targetStorage: 'thin',
  diskBytes: 40 * 2 ** 30, lastSyncAt: '2026-12-18T06:00:00Z', lastError: null, rpo: { ok: true, reason: 'ok' }, failover: null, ...over,
})

describe('복제 상태 → 그림 상태', () => {
  it('오류 · 복사 중 · 늦음 · 정상 · 전환됨', () => {
    expect(replicaState(rep({ rpo: { ok: false, reason: 'error' } }))).toBe('bad')
    expect(replicaState(rep({ transfer: { bps: 1 } }))).toBe('sync')
    expect(replicaState(rep({ hasCopy: false }))).toBe('sync')
    expect(replicaState(rep({ rpo: { ok: false, reason: 'late' } }))).toBe('warn')
    expect(replicaState(rep())).toBe('ok')
    expect(replicaState(rep({ failover: { at: 'x' } }))).toBe('idle')
  })
  it('가장 나쁜 상태 · 급한 순', () => {
    expect(worst(['ok', 'sync', 'warn'])).toBe('warn')
    expect(worst([])).toBe('ok')
    const g = (id: string, st: any) => ({ id, name: id, home: 'a' as const, vms: [{ id, name: id, state: st }], lastSyncAt: null })
    expect(byUrgency([g('a', 'ok'), g('b', 'bad'), g('c', 'sync')]).map(x => x.id)).toEqual(['b', 'c', 'a'])
    expect(groupState({ ...g('x', 'ok'), state: 'warn' })).toBe('warn')
    expect(countVms([g('a', 'ok'), g('b', 'bad')])).toMatchObject({ ok: 1, bad: 1 })
  })
  it('사이트 판에 넘치는 그룹은 개수만', () => {
    const gs = Array.from({ length: 10 }, (_, i) => ({ id: `g${i}`, name: `g${i}`, home: (i < 8 ? 'a' : 'b') as 'a' | 'b', vms: [], lastSyncAt: null }))
    const s = sideLists(gs, 'a', 6)
    expect(s.mine).toHaveLength(6)
    expect(s.other).toHaveLength(2)
    expect(s.hidden).toBe(2)
    expect(s.hiddenAllOk).toBe(true)
  })
  it('전송 속도: 복사 중이면 합, 아니면 최근 성공 평균', () => {
    expect(recentBps([rep({ transfer: { bps: 100 } }), rep({ transfer: { bps: 50 } })])).toBe(150)
    expect(recentBps([rep({ recent: [{ ok: true, bps: 100 }, { ok: false, bps: 999 }, { ok: true, bps: 300 }] })])).toBe(200)
    expect(recentBps([rep()])).toBeNull()
  })
})

describe('VMware → Proxmox 모델', () => {
  it('그룹 · 작업에 안 든 VM · 지역 · 저장소 · 방식', () => {
    const r1 = rep()
    const r2 = rep({ id: 'r2', name: 'erp-web', transfer: { bps: 2048 } })
    const r3 = rep({ id: 'r3', name: 'lonely' })
    const [m] = vmwareMapModels({
      ko: true, ungroupedName: '복제 작업에 안 든 VM',
      groups: [{ id: 'g1', name: 'ERP 업무', lastSyncAt: null, members: [{ jobId: 'r1', replica: r1 }, { jobId: 'r2', replica: r2 }], policy: { points: { keep: 4 }, quiesce: true }, policyText: { replicaSchedule: '4시간마다' } }],
      replicas: [r1, r2, r3],
      sites: [{ cluster_id: 'vc', name: 'vcenter-01', role: 'primary', platform: 'vmware', node_count: 3 }, { cluster_id: 'pve', name: 'makus-pve01', role: 'dr', node_count: 2 }],
      map: {
        sites: { vc: { location: '서울', host: '10.0.0.5', hosts: 3 }, pve: { location: '대전', host: '10.0.1.5' } },
        stores: { r1: { source: [{ name: 'datastore1', usedPct: 64 }], target: [{ name: 'thin', type: 'lvmthin', usedPct: 38 }] } },
        latencyMs: { pve: 4 },
      },
    })
    expect(m.a.location).toBe('서울')
    expect(m.b.location).toBe('대전')
    expect(m.groups.map(g => g.name)).toEqual(['ERP 업무', '복제 작업에 안 든 VM'])
    expect(m.groups[0].vms.map(v => v.state)).toEqual(['ok', 'sync'])
    expect(m.storesA).toEqual([{ name: 'datastore1', usedPct: 64 }])
    expect(m.storesB[0]).toEqual({ name: 'thin · LVM-thin', usedPct: 38, engine: 'lvmthin' })
    // VM 마다 양쪽 저장소 이름 — 저장소 목록 이름과 같아야 선이 이어짐
    expect(m.groups[0].vms[0]).toMatchObject({ storeA: 'datastore1', storeB: 'thin · LVM-thin' })
    expect(m.method.join(' / ')).toContain('4시간마다')
    expect(m.method.join(' / ')).toContain('복구 지점 4개')
    expect(m.latencyMs).toBe(4)
    expect(m.bps).toBe(2048)
  })
  it('원본 → 대상 쌍마다 모델 하나, 장애 전환된 그룹은 복구 쪽에서 운영', () => {
    const a = rep({ failover: { at: 'x' } })
    const b = rep({ id: 'r2', targetConnectionId: 'pve2' })
    const ms = vmwareMapModels({ ko: false, ungroupedName: 'x', groups: [{ id: 'g', name: 'g', lastSyncAt: null, members: [{ jobId: 'r1', replica: a }] }], replicas: [a, b], sites: [] })
    expect(ms).toHaveLength(2)
    expect(ms[0].groups[0].home).toBe('b')
  })
})

describe('Proxmox ↔ Proxmox 모델', () => {
  const job = (o: any) => ({ id: 'j', name: 'web', vm_ids: [101], source_cluster: 'hq', target_cluster: 'dr', target_pool: 'tank', storage_engine: 'zfs', status: 'synced', last_sync: new Date().toISOString(), rpo_target: 900, throughput_bps: 0, ...o })
  it('작업 상태', () => {
    expect(pveJobState(job({ status: 'error' }))).toBe('bad')
    expect(pveJobState(job({ status: 'syncing' }))).toBe('sync')
    expect(pveJobState(job({ status: 'paused' }))).toBe('idle')
    expect(pveJobState(job({ last_sync: new Date(Date.now() - 3 * 900_000).toISOString() }))).toBe('warn')
    expect(pveJobState(job({}))).toBe('ok')
  })
  it('양방향은 한 쌍 · 주 사이트가 왼쪽 · VM 이름', () => {
    const ms = pveMapModels({
      ko: true,
      sites: [{ cluster_id: 'dr', name: 'pve-dr', role: 'dr', node_count: 2, vm_count: 5 }, { cluster_id: 'hq', name: 'pve-hq', role: 'primary', node_count: 3, vm_count: 20 }],
      jobs: [job({}), job({ id: 'k', name: 'mail', source_cluster: 'dr', target_cluster: 'hq', vm_ids: [201] })],
      locations: { hq: '서울', dr: '부산' }, vmNamesByConn: { hq: { 101: 'web-01' } },
    })
    expect(ms).toHaveLength(1)
    expect(ms[0].a.location).toBe('서울')
    expect(ms[0].groups.find(g => g.id === 'j')!.home).toBe('a')
    expect(ms[0].groups.find(g => g.id === 'k')!.home).toBe('b')
    expect(ms[0].groups[0].vms[0].name).toBe('web-01')
    expect(ms[0].storesB[0]).toMatchObject({ name: 'tank', engine: 'zfs' })
    expect(ms[0].groups.find(g => g.id === 'j')!.vms[0]).toMatchObject({ storeA: 'ZFS', storeB: 'tank' })
    expect(ms[0].groups.find(g => g.id === 'k')!.vms[0]).toMatchObject({ storeA: 'tank', storeB: 'ZFS' })
  })
})

describe('이름 없는 복제 작업', () => {
  it('VM 이름으로 부르고, 정렬이 멈추지 않음', () => {
    const j = (id: string, vm_names: string[] | undefined) => ({ id, name: undefined as unknown as string, vm_ids: [1, 2, 3], vm_names, source_cluster: 'hq', target_cluster: 'dr', target_pool: 'tank', storage_engine: 'zfs', status: 'synced', last_sync: new Date().toISOString(), rpo_target: 900, throughput_bps: 0 })
    const [m] = pveMapModels({ ko: true, sites: [], jobs: [j('a', ['web', 'db', 'api']), j('b', undefined)] })
    expect(byUrgency(m.groups).map(g => g.name).sort()).toEqual(['VM 1, VM 2 +1', 'web, db +1'])
  })
})

describe('복제 작업에 안 든 VM — 실패하고 남은 작업', () => {
  it('같은 VM 이 다른 작업으로 정상 복제 중이면 남은 실패 작업은 상태 · 마지막 복제에서 빼고 정리 필요로 알림', () => {
    const now = rep({ id: 'new', name: 'Ubuntu26 (1)', lastSyncAt: '2026-12-29T08:58:00Z' })
    const old = rep({ id: 'old', name: 'Ubuntu26 (1)', active: false, status: 'failed', failover: { at: '2026-12-26T09:00:00Z' }, lastSyncAt: '2026-12-26T09:01:00Z', rpo: { ok: false, reason: 'late' } })
    const [m] = vmwareMapModels({ ko: true, ungroupedName: '복제 작업에 안 든 VM', groups: [], replicas: [now, old], sites: [] })
    const g = m.groups.find(x => x.id === '_ungrouped')!
    expect(g.vms.map(v => v.id)).toEqual(['new'])
    expect(g.lastSyncAt).toBe('2026-12-29T08:58:00Z')
    expect(g.name).toBe('복제 작업에 안 든 VM · 정리 필요 1')
    expect(groupState(g)).toBe('ok')
  })

  it('따로 장애 전환한 VM(같은 VM 의 다른 복제 없음)은 그대로 보임', () => {
    const fo = rep({ id: 'fo', name: 'web', active: false, status: 'completed', failover: { at: 'x' } })
    const [m] = vmwareMapModels({ ko: true, ungroupedName: 'u', groups: [], replicas: [fo], sites: [] })
    expect(m.groups[0].vms.map(v => v.id)).toEqual(['fo'])
    expect(m.groups[0].name).toBe('u')
  })
})
