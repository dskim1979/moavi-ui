import { describe, expect, it } from 'vitest'
import type { MicrosegPolicy, MicrosegZone, MicrosegFlow } from '@/lib/microseg/types'
import type { PolicyGuest } from '@/app/(dashboard)/automation/network/components/microseg/zoneModel'
import { guestId } from '@/app/(dashboard)/automation/network/components/microseg/zoneModel'
import { maximum, policyMaps, priorityPath, reach } from './blastPolicy'
import { diagramLinks } from './PolicyDiagram'

const zones = ['z1', 'z2', 'z3', 'z4'].map((id) => ({ id, name: id })) as MicrosegZone[]
const flows = [
  ['z1', 'z2'],
  ['z2', 'z3'],
  ['z4', 'z3'],
].map(([src_zone_id, dst_zone_id], i) => ({ id: String(i), src_zone_id, dst_zone_id, proto: 'tcp', dport: '123' })) as MicrosegFlow[]
const snap = { tag_prefix: 'z-', zones, flows }
const guests = zones.map((z, i) => ({ vmid: i, name: z.id, type: 'qemu', connectionId: 'c', tags: ['z-' + z.name] })) as PolicyGuest[]
const draft = {
  zones,
  flows: flows.slice(1),
  policy: { tag_prefix: 'z-' },
  last_revision: { id: 'rev' },
  pending_changes: true,
  pending_members: [],
} as unknown as MicrosegPolicy
describe('허용 경로 비교', () => {
  it('영역 수 우선, 다른 서비스가 남으면 같은 경로의 삭제를 추천하지 않는다', () => {
    const { current, draft: after } = policyMaps(draft, guests, snap)
    const r = maximum(current)!
    expect(r.start.id).toBe('z1')
    expect(priorityPath(current!, r)?.path.map((z) => z.id)).toEqual(['z1', 'z2', 'z3'])
    expect(diagramLinks(current!, [], r)).toHaveLength(2)
    expect(reach(after, { zone: 'z1' })?.reachedZones).toBe(0)
    const repeated = { ...current!, flows: flows.flatMap((f) => [f, { ...f, id: 'copy' + f.id }]) }
    expect(priorityPath(repeated, r)).toBeNull()
  })
  it('이름 변경·이동·미배정과 적용본 조회 실패를 구분한다', () => {
    const move = { id: 'm1', policy_id: 'p1', type: 'qemu' as const, vmid: 0, connection_id: 'c', node: 'n', zone_id: 'z2' }
    const start = { zone: 'z1', vm: guestId(guests[0]) }
    const mapped = policyMaps(
      { ...draft, zones: zones.map((z) => ({ ...z, name: 'new' + z.name })), pending_members: [move] },
      guests,
      snap
    )
    expect(reach(mapped.current, start)?.start.id).toBe('z1')
    expect(reach(mapped.draft, start)?.start.id).toBe('z2')
    expect(mapped.draft.nodes[1].members).toBe(2)
    expect(reach(policyMaps({ ...draft, pending_members: [{ ...move, zone_id: '' }] }, guests, snap).draft, start)).toBeNull()
    expect(policyMaps(draft, guests).current).toBeNull()
  })
})
