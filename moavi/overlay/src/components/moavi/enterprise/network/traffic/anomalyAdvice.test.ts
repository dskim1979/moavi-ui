// MOAVI 이상 트래픽 — 탐지마다 막을지 권고
import { describe, expect, it } from 'vitest'

import { adviceOf } from './anomalyAdvice'
import { DEFAULT_THRESHOLDS, detectAnomalies, parseThresholds, serviceNameOf, type Anomaly } from './anomalyModel'

const GB = 1024 ** 3, MB = 1024 ** 2
const a = (over: Partial<Anomaly>): Anomaly => ({ id: 'x', kind: 'exfil', level: 'danger', who: 'erp-db', pairKeys: ['10.0.0.5|8.8.8.8|tcp|22'], ...over })

describe('adviceOf', () => {
  it('blocks a large transfer to a never-seen outside address', () => {
    const r = adviceOf(a({ kind: 'exfil', target: '203.0.113.9', bytes: 2 * GB, isNew: true, service: 'HTTPS', vmid: 101 }))
    expect(r.verdict).toBe('block')
    expect(r.action).toBe('block')
    expect(r.reasons.join(' ')).toMatch(/한 번도 보낸 적 없는/)
    expect(r.reasons.join(' ')).toContain('2.0 GiB')
  })
  it('asks to check first when the address is known and the volume is moderate over HTTPS', () => {
    expect(adviceOf(a({ kind: 'exfil', target: '203.0.113.9', bytes: 300 * MB, isNew: false, ratio: 6, service: 'HTTPS', vmid: 101 })).verdict).toBe('review')
  })
  it('blocks a known address too when it goes over SSH or is huge', () => {
    expect(adviceOf(a({ kind: 'exfil', bytes: 300 * MB, isNew: false, ratio: 6, service: 'SSH', vmid: 101 })).verdict).toBe('block')
    expect(adviceOf(a({ kind: 'exfil', bytes: 20 * GB, isNew: false, ratio: 6, service: 'HTTPS', vmid: 101 })).verdict).toBe('block')
  })
  it('blocks an outside scanner, isolates an internal one only when it hits very many targets', () => {
    expect(adviceOf(a({ kind: 'scan', level: 'warn', external: true, srcIp: '198.51.100.7', targets: 40 })).verdict).toBe('block')
    const inner = adviceOf(a({ kind: 'scan', level: 'warn', external: false, vmid: 102, targets: 15 }))
    expect(inner.verdict).toBe('review')
    expect(inner.action).toBe('isolate')
    expect(adviceOf(a({ kind: 'scan', level: 'warn', external: false, vmid: 102, targets: 80 })).verdict).toBe('block')
  })
  it('restricts admin ports, blocks services that must never be open', () => {
    expect(adviceOf(a({ kind: 'risky', level: 'warn', service: 'RDP', count: 12, vmid: 103 })).verdict).toBe('restrict')
    expect(adviceOf(a({ kind: 'risky', level: 'warn', service: 'SMB', count: 3, vmid: 103 })).verdict).toBe('block')
    expect(adviceOf(a({ kind: 'risky', level: 'warn', service: 'MySQL', count: 1, vmid: 103 })).verdict).toBe('block')
  })
  it('never blocks spikes, drops and new links by itself', () => {
    expect(adviceOf(a({ kind: 'spike', level: 'danger', ratio: 12, bytes: 900 * MB })).verdict).toBe('review')
    expect(adviceOf(a({ kind: 'spike', level: 'warn', ratio: 4, bytes: 40 * MB })).verdict).toBe('watch')
    expect(adviceOf(a({ kind: 'drop', level: 'info' })).verdict).toBe('watch')
    expect(adviceOf(a({ kind: 'new', level: 'info', count: 3 })).action).toBeNull()
  })
  it('speaks English too', () => {
    expect(adviceOf(a({ kind: 'risky', level: 'warn', service: 'RDP', count: 2, vmid: 1 }), false).title).toBe('Restrict the source')
  })
})

describe('thresholds', () => {
  it('names risky ports so the advice can judge them', () => {
    expect(serviceNameOf(445, 'tcp')).toBe('SMB')
    expect(serviceNameOf(23, 'tcp')).toBe('Telnet')
    expect(serviceNameOf(12345, 'udp')).toBe('udp/12345')
  })
  it('keeps defaults for missing or invalid values', () => {
    expect(parseThresholds({ exfilMB: 500, dropRatio: 3, scanTargets: -1 })).toEqual({ ...DEFAULT_THRESHOLDS, exfilMB: 500 })
  })
  it('a higher exfil threshold silences a 150 MB transfer, a lower scan threshold catches 5 targets', () => {
    const pairs = [{ src_ip: '10.0.0.5', dst_ip: '203.0.113.9', src_vmid: 101, bytes: 150 * MB, protocol: 'tcp', dst_port: 443 }]
    const talkers = [{ vmid: 101, vm_name: 'erp-db', bytes_in: 0, bytes_out: 150 * MB }]
    const base = { talkersNow: talkers, talkersWeek: talkers, pairsNow: pairs, pairsWeek: pairs, windowS: 3600, service: serviceNameOf }
    expect(detectAnomalies(base).some(x => x.kind === 'exfil')).toBe(true)
    expect(detectAnomalies({ ...base, thresholds: { ...DEFAULT_THRESHOLDS, exfilMB: 200 } }).some(x => x.kind === 'exfil')).toBe(false)
    const scan = Array.from({ length: 5 }, (_, i) => ({ src_ip: '10.0.0.9', dst_ip: `10.0.1.${i}`, src_vmid: 109, bytes: 1000, protocol: 'tcp', dst_port: 22 }))
    const s = { ...base, pairsNow: scan, pairsWeek: scan }
    expect(detectAnomalies(s).some(x => x.kind === 'scan')).toBe(false)
    const found = detectAnomalies({ ...s, thresholds: { ...DEFAULT_THRESHOLDS, scanTargets: 5 } }).find(x => x.kind === 'scan')!
    expect(found).toMatchObject({ srcIp: '10.0.0.9', external: false, targets: 5 })
  })
})
