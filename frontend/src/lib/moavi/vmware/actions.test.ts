// MOAVI VMware VM 관리 — 스냅샷 트리 읽기 · vSphere 고장을 알아듣는 말로
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/vmware/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { describe, expect, it } from 'vitest'

import { faultMessage, parseSnapshots } from './actions'

describe('vmware actions', () => {
  it('flattens the snapshot tree with depth and the current one', () => {
    const val = '<rootSnapshotList><snapshot type="VirtualMachineSnapshot">snapshot-1</snapshot><vm type="VirtualMachine">vm-1</vm><name>base</name><description>first</description><id>1</id><createTime>2026-11-01T00:00:00Z</createTime>' +
      '<childSnapshotList><snapshot type="VirtualMachineSnapshot">snapshot-2</snapshot><vm type="VirtualMachine">vm-1</vm><name>a &amp; b</name><description></description><id>2</id><createTime>2026-11-02T00:00:00Z</createTime></childSnapshotList></rootSnapshotList>'
    expect(parseSnapshots(val, 'snapshot-2')).toEqual([
      { mor: 'snapshot-1', name: 'base', description: 'first', created: '2026-11-01T00:00:00Z', current: false, depth: 0 },
      { mor: 'snapshot-2', name: 'a & b', description: '', created: '2026-11-02T00:00:00Z', current: true, depth: 1 },
    ])
  })

  it('explains a free ESXi refusal, a wrong power state and missing tools', () => {
    expect(faultMessage('<faultstring>Current license or ESXi version prohibits execution of the requested operation.</faultstring>', false)?.code).toBe('restricted')
    expect(faultMessage('<soapenv:Fault><faultstring>x</faultstring><detail><InvalidPowerStateFault/></detail></soapenv:Fault>', true)?.code).toBe('state')
    expect(faultMessage('<faultstring>x</faultstring><ToolsUnavailableFault/>', false)?.message).toContain('VMware Tools')
    expect(faultMessage('<returnval>ok</returnval>', false)).toBeNull()
  })
})
