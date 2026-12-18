// MOAVI 사이트 복구 · 다른 하이퍼바이저 보호 — 순수 함수 시험 (예약 · MAC·IP·이름 · 사본 명령 · RPO · 볼륨 잠금)
import { describe, expect, it } from 'vitest'

import { withReplicaVolumes, replicaVolumesBusy } from '@/lib/migration/warm/replica-lock'

import { cloneMethodFor, detachCommand, leftoverCleanupCommand, lvmOf, rbdSpecOf, snapshotCloneCommand, zfsDatasetOf } from './clone'
import { identityCommand, linuxIdentityScript, macOf, newMac, parseGuestIdentity, testNet, windowsIdentityPs1, withMac } from './guest-identity'
import { describeDrillSchedule, nextDrillRun, parseDrillSchedule } from './schedule'
import { expectedIntervalSec, rpoOf, speedBps, transferOf } from './view'

describe('drill schedule', () => {
  it('parses and rejects', () => {
    expect(parseDrillSchedule({ kind: 'weekly', day: 0, time: '03:00', tz: 'Asia/Seoul' })).toEqual({ kind: 'weekly', day: 0, time: '03:00', tz: 'Asia/Seoul' })
    expect(parseDrillSchedule({ kind: 'monthly', week: 'last', day: 0, time: '03:00', tz: 'Asia/Seoul' })?.kind).toBe('monthly')
    expect(parseDrillSchedule({ kind: 'monthly', week: 5, day: 0, time: '03:00', tz: 'Asia/Seoul' })).toBeNull()
    expect(parseDrillSchedule({ kind: 'weekly', day: 7, time: '03:00', tz: 'Asia/Seoul' })).toBeNull()
    expect(parseDrillSchedule({ kind: 'weekly', day: 1, time: '3:00', tz: 'Asia/Seoul' })).toBeNull()
    expect(parseDrillSchedule({ kind: 'weekly', day: 1, time: '03:00', tz: 'Not/AZone' })).toBeNull()
  })
  it('finds the last Sunday of the month at 03:00 KST', () => {
    // 2026-12-04 12:00 KST → 2026-12-27 (일) 03:00 KST = 2026-12-26T18:00Z
    const from = Date.parse('2026-12-04T03:00:00Z')
    expect(new Date(nextDrillRun({ kind: 'monthly', week: 'last', day: 0, time: '03:00', tz: 'Asia/Seoul' }, from)).toISOString()).toBe('2026-12-26T18:00:00.000Z')
  })
  it('rolls to next month once this month has passed', () => {
    const from = Date.parse('2026-12-28T00:00:00Z')
    // 2027-01 의 둘째 토요일 = 1월 9일 02:00 KST
    expect(new Date(nextDrillRun({ kind: 'monthly', week: 2, day: 6, time: '02:00', tz: 'Asia/Seoul' }, from)).toISOString()).toBe('2027-01-08T17:00:00.000Z')
  })
  it('weekly is within 7 days and later than now', () => {
    const from = Date.parse('2026-12-04T03:00:00Z') // 금
    const t = nextDrillRun({ kind: 'weekly', day: 0, time: '03:00', tz: 'Asia/Seoul' }, from)
    expect(new Date(t).toISOString()).toBe('2026-12-05T18:00:00.000Z')
  })
  it('describes', () => {
    expect(describeDrillSchedule({ kind: 'monthly', week: 'last', day: 0, time: '03:00', tz: 'Asia/Seoul' })).toBe('매월 마지막 일요일 03:00')
    expect(describeDrillSchedule({ kind: 'weekly', day: 6, time: '02:30', tz: 'Asia/Seoul' }, false)).toBe('every Saturday at 02:30')
  })
})

describe('guest identity', () => {
  it('validates input', () => {
    expect(parseGuestIdentity({ hostname: ' ', nics: [] })).toBeNull()
    expect(parseGuestIdentity({ hostname: 'erp-dr', nics: [{ index: 0, address: '10.0.0.5', prefix: '24', gateway: '10.0.0.1', dns: '10.0.0.10, 8.8.8.8' }] }))
      .toEqual({ hostname: 'erp-dr', nics: [{ index: 0, address: '10.0.0.5', prefix: 24, gateway: '10.0.0.1', dns: ['10.0.0.10', '8.8.8.8'] }] })
    expect(() => parseGuestIdentity({ hostname: 'bad_name' })).toThrow()
    expect(() => parseGuestIdentity({ nics: [{ index: 0, address: '10.0.0.300', prefix: 24 }] })).toThrow()
    expect(() => parseGuestIdentity({ nics: [{ index: 0, address: '10.0.0.3', prefix: 33 }] })).toThrow()
    expect(() => parseGuestIdentity({ hostname: "x'; rm -rf /" })).toThrow()
  })
  it('makes new MACs in the Proxmox range and swaps them in NIC values', () => {
    const m = newMac()
    expect(m).toMatch(/^BC:24:11:[0-9A-F]{2}:[0-9A-F]{2}:[0-9A-F]{2}$/)
    expect(newMac()).not.toBe(m)
    expect(withMac('virtio=00:50:56:A1:3C:07,bridge=vmbr0,tag=120,firewall=1', m)).toBe(`virtio=${m},bridge=vmbr0,tag=120,firewall=1`)
    expect(macOf('e1000=00:50:56:a1:3c:07,bridge=vmbr0')).toBe('00:50:56:A1:3C:07')
    // 복제본 VM 의 NIC 꼴 — macaddr 가 두 번 들어가면 PVE 400 (duplicate key … macaddr)
    expect(withMac('model=virtio,macaddr=00:50:56:A1:3C:07,bridge=vmbr0,tag=120', m)).toBe(`virtio=${m},bridge=vmbr0,tag=120`)
    expect(withMac('e1000,macaddr=00:50:56:A1:3C:07,bridge=vmbr0', m)).toBe(`e1000=${m},bridge=vmbr0`)
    expect(withMac('bridge=vmbr0,model=vmxnet3,macaddr=00:50:56:A1:3C:07', m)).toBe(`vmxnet3=${m},bridge=vmbr0`)
    expect(macOf('model=virtio,macaddr=00:50:56:a1:3c:07,bridge=vmbr0')).toBe('00:50:56:A1:3C:07')
    expect(testNet('model=virtio,macaddr=00:50:56:A1:3C:07,bridge=vmbr0,firewall=1', 'BC:24:11:00:00:01', { mode: 'down' })).toBe('virtio=BC:24:11:00:00:01,bridge=vmbr0,link_down=1')
  })
  it('builds the test VM NIC: new MAC, chosen bridge/VLAN or link down, no firewall', () => {
    const net = 'virtio=00:50:56:A1:3C:07,bridge=vmbr0,tag=120,firewall=1'
    expect(testNet(net, 'BC:24:11:00:00:01', { mode: 'down' })).toBe('virtio=BC:24:11:00:00:01,bridge=vmbr0,tag=120,link_down=1')
    expect(testNet(net, 'BC:24:11:00:00:01', { mode: 'bridge', bridge: 'vmbr9', vlan: 999 })).toBe('virtio=BC:24:11:00:00:01,bridge=vmbr9,tag=999')
    expect(testNet(net, 'BC:24:11:00:00:01', { mode: 'bridge', bridge: 'vmbr9' })).toBe('virtio=BC:24:11:00:00:01,bridge=vmbr9')
  })
  it('linux script matches NICs by the new MAC and covers every network stack', () => {
    const s = linuxIdentityScript({ hostname: 'erp-dr', nics: [{ index: 1, address: '10.9.0.5', prefix: 24, gateway: '10.9.0.1', dns: ['10.9.0.10'] }] }, ['BC:24:11:00:00:01', 'BC:24:11:00:00:02'])
    expect(s).toContain("HN='erp-dr'")
    expect(s).toContain("wait_if 'bc:24:11:00:00:02'")
    expect(s).not.toContain('bc:24:11:00:00:01')
    for (const k of ['nmcli con add', '99-moavi-dr.yaml', '/etc/network/interfaces', 'ifcfg-$IF', '99-disable', 'cloud.cfg.d']) if (k !== '99-disable') expect(s).toContain(k)
    expect(s).toContain('10.9.0.5/24')
  })
  it('windows script finds the adapter by MAC and renames last', () => {
    const s = windowsIdentityPs1({ hostname: 'erp-dr', nics: [{ index: 0, address: '10.9.0.5', prefix: 24, gateway: '10.9.0.1', dns: ['10.9.0.10'] }] }, ['BC:24:11:00:00:01'])
    expect(s).toContain("Find-Nic 'BC-24-11-00-00-01'")
    expect(s).toContain("-IPAddress '10.9.0.5' -PrefixLength 24 -DefaultGateway '10.9.0.1'")
    expect(s.indexOf('Rename-Computer')).toBeGreaterThan(s.indexOf('New-NetIPAddress'))
  })
  it('virt-customize command passes every disk and a firstboot', () => {
    const lin = identityCommand({ devices: ['/dev/zvol/rpool/data/vm-9203-disk-0', '/dev/zvol/rpool/data/vm-9203-disk-1'], windows: false, script: '#!/bin/sh\n', workDir: '/tmp/moavi-dr-x' })
    expect(lin).toContain("-a '/dev/zvol/rpool/data/vm-9203-disk-0' -a '/dev/zvol/rpool/data/vm-9203-disk-1'")
    expect(lin).toContain("--firstboot '/tmp/moavi-dr-x/identity.sh'")
    const win = identityCommand({ devices: ['/dev/rbd0'], windows: true, script: 'x', workDir: '/tmp/moavi-dr-x' })
    expect(win).toContain('--firstboot-command')
    expect(win).toContain('moavi-dr-identity.ps1')
  })
})

describe('clone commands', () => {
  it('picks the method by storage type', () => {
    expect(cloneMethodFor('zfspool')).toBe('zfs')
    expect(cloneMethodFor('lvmthin')).toBe('lvmthin')
    expect(cloneMethodFor('rbd')).toBe('rbd')
    expect(cloneMethodFor('lvm')).toBe('copy')        // thick · 공유 LVM (볼륨 체인이어도 raw 복제본은 스냅샷 못 함)
    expect(cloneMethodFor('iscsi')).toBe('copy')
    expect(cloneMethodFor('dir')).toBe('copy')
  })
  it('parses storage paths', () => {
    expect(zfsDatasetOf('/dev/zvol/rpool/data/vm-9103-disk-0')).toBe('rpool/data/vm-9103-disk-0')
    expect(lvmOf('/dev/pve/vm-9103-disk-0')).toEqual({ vg: 'pve', lv: 'vm-9103-disk-0' })
    expect(() => lvmOf('/dev/mapper/pve-vm')).toThrow()
    expect(rbdSpecOf('rbd:ceph-vm/vm-9103-disk-0:conf=/etc/pve/ceph.conf')).toEqual({ pool: 'ceph-vm', image: 'vm-9103-disk-0' })
    expect(rbdSpecOf('/dev/rbd-pve/abc-123/ceph-vm/vm-9103-disk-0')).toEqual({ pool: 'ceph-vm', image: 'vm-9103-disk-0' })
  })
  it('zfs: snapshot + clone next to the source, leftover snapshot', () => {
    const r = snapshotCloneCommand('zfs', '/dev/zvol/rpool/data/vm-9103-disk-0', 'vm-9203-disk-0', 'moavi-dr-abcd')
    expect(r.cmd).toContain("zfs snapshot 'rpool/data/vm-9103-disk-0@moavi-dr-abcd'")
    expect(r.cmd).toContain("zfs clone 'rpool/data/vm-9103-disk-0@moavi-dr-abcd' 'rpool/data/vm-9203-disk-0'")
    expect(r.leftover).toEqual({ kind: 'zfs-snap', snapshot: 'rpool/data/vm-9103-disk-0@moavi-dr-abcd' })
    expect(leftoverCleanupCommand(r.leftover!)).toContain("zfs destroy 'rpool/data/vm-9103-disk-0@moavi-dr-abcd'")
    expect(detachCommand('zfs', '/dev/zvol/rpool/data/vm-9203-disk-0')).toContain("zfs promote 'rpool/data/vm-9203-disk-0'")
  })
  it('lvm-thin: activatable thin snapshot, nothing left over', () => {
    const r = snapshotCloneCommand('lvmthin', '/dev/pve/vm-9103-disk-0', 'vm-9203-disk-0', 'moavi-dr-abcd')
    expect(r.cmd).toContain("lvcreate -s -kn -n 'vm-9203-disk-0' 'pve/vm-9103-disk-0'")
    expect(r.leftover).toBeNull()
    expect(detachCommand('lvmthin', '/dev/pve/vm-9203-disk-0')).toBeNull()
  })
  it('rbd: protected snapshot + clone, flatten to detach', () => {
    const r = snapshotCloneCommand('rbd', 'rbd:ceph-vm/vm-9103-disk-0:conf=x', 'vm-9203-disk-0', 'moavi-dr-abcd')
    expect(r.cmd).toContain("rbd snap protect 'ceph-vm/vm-9103-disk-0@moavi-dr-abcd'")
    expect(r.cmd).toContain("rbd clone 'ceph-vm/vm-9103-disk-0@moavi-dr-abcd' 'ceph-vm/vm-9203-disk-0'")
    expect(leftoverCleanupCommand(r.leftover!)).toContain('rbd snap unprotect')
    expect(detachCommand('rbd', 'rbd:ceph-vm/vm-9203-disk-0:conf=x')).toContain("rbd flatten 'ceph-vm/vm-9203-disk-0'")
  })
  it('refuses odd names', () => {
    expect(() => snapshotCloneCommand('zfs', '/dev/zvol/rpool/data/vm-1-disk-0', 'vm-2 disk', 's')).toThrow()
    expect(() => snapshotCloneCommand('lvmthin', '/dev/pve/vm-1-disk-0', 'vm-2-disk-0', 'a;b')).toThrow()
  })
})

describe('rpo', () => {
  it('expected interval from the schedule', () => {
    expect(expectedIntervalSec({ kind: 'every', hours: 4 })).toBe(14400)
    expect(expectedIntervalSec({ kind: 'daily', times: ['02:00', '14:00'], tz: 'Asia/Seoul' })).toBe(43200)
    expect(expectedIntervalSec({ kind: 'weekly', days: [0], time: '02:00', tz: 'Asia/Seoul' })).toBe(604800)
    expect(expectedIntervalSec(null, 1800)).toBe(1800)
  })
  it('ok within interval + 1 h, late after, error when the last run failed', () => {
    const now = Date.parse('2026-12-04T10:00:00Z')
    expect(rpoOf({ lastSyncAt: '2026-12-04T05:30:00Z', lastErrorAt: null, intervalSec: 14400, now }).ok).toBe(true)
    expect(rpoOf({ lastSyncAt: '2026-12-04T04:00:00Z', lastErrorAt: null, intervalSec: 14400, now }).reason).toBe('late')
    expect(rpoOf({ lastSyncAt: '2026-12-04T05:00:00Z', lastErrorAt: '2026-12-04T09:50:00Z', intervalSec: 14400, now }).reason).toBe('error')
    expect(rpoOf({ lastSyncAt: null, lastErrorAt: null, intervalSec: 14400, now }).reason).toBe('none')
  })
})

describe('replication job policy', () => {
  it('a job RPO objective replaces schedule + 1 h', () => {
    const now = Date.parse('2026-12-06T12:00:00Z')
    const at = (m: number) => new Date(now - m * 60_000).toISOString()
    expect(rpoOf({ lastSyncAt: at(50), lastErrorAt: null, intervalSec: 86400, now }).ok).toBe(true)
    expect(rpoOf({ lastSyncAt: at(50), lastErrorAt: null, intervalSec: 86400, now, targetSec: 30 * 60 })).toMatchObject({ ok: false, reason: 'late' })
    expect(rpoOf({ lastSyncAt: at(20), lastErrorAt: null, intervalSec: 86400, now, targetSec: 30 * 60 }).ok).toBe(true)
  })
  it('checks the policy input', async () => {
    const { parseGroupPolicy, DEFAULT_POLICY } = await import('./store')
    expect(parseGroupPolicy(undefined)).toEqual(DEFAULT_POLICY)
    expect(parseGroupPolicy({ replicaSchedule: { kind: 'every', hours: 4 }, rpoTargetMin: 60, mail: 'always' })).toEqual({ replicaSchedule: { kind: 'every', hours: 4 }, rpoTargetMin: 60, mail: 'always' })
    expect(parseGroupPolicy({ replicaSchedule: { kind: 'every', hours: 99 }, rpoTargetMin: 1, mail: 'x' })).toEqual(DEFAULT_POLICY)
    // 복구 지점 · 앱 일관성 · 대역폭 · 네트워크 대응 · IP 규칙
    const p = parseGroupPolicy({
      points: { keep: 24, dailyDays: 7 }, quiesce: true, copyRateLimit: { mbps: 200 }, rpoMail: false,
      networkMap: [{ source: 'PG-DB', bridge: 'vmbr0', vlanTag: 30 }], ipRules: [{ from: '10.10.30.', to: '10.20.30.', gateway: '10.20.30.1' }, { from: 'x', to: 'y' }],
    })
    expect(p).toMatchObject({ points: { keep: 24, dailyDays: 7 }, quiesce: true, copyRateLimit: { mbps: 200 }, rpoMail: false, networkMap: [{ source: 'PG-DB', bridge: 'vmbr0', vlanTag: 30 }] })
    expect(p.ipRules).toEqual([{ from: '10.10.30.', to: '10.20.30.', gateway: '10.20.30.1' }])
  })

  it('applies an IP rule and maps the test network per NIC', async () => {
    const { applyIpRules } = await import('./store')
    const { testNetworkFor } = await import('./guest-identity')
    expect(applyIpRules('10.10.30.11', [{ from: '10.10.30.', to: '10.20.30.', gateway: '10.20.30.1' }])).toEqual({ address: '10.20.30.11', gateway: '10.20.30.1', dns: undefined })
    expect(applyIpRules('192.168.0.5', [{ from: '10.10.30.', to: '10.20.30.' }])).toBeNull()
    const net = { mode: 'map' as const, map: [{ source: 'PG-DB', mode: 'bridge' as const, bridge: 'vmbr9', vlan: 930 }] }
    expect(testNetworkFor(net, 'PG-DB')).toEqual({ mode: 'bridge', bridge: 'vmbr9', vlan: 930 })
    expect(testNetworkFor(net, 'PG-WEB')).toEqual({ mode: 'down' })
    expect(testNetworkFor({ mode: 'down' }, 'PG-DB')).toEqual({ mode: 'down' })
  })
})

describe('replica transfer', () => {
  it('reads the copy of this pass: %, copied, left, speed and time left — only while it runs', () => {
    const j = { status: 'delta_sync', currentStep: 'delta_3', totalBytes: 20 * 1024 ** 3, bytesTransferred: 5 * 1024 ** 3, transferSpeed: '128 MB/s', progress: 61 }
    expect(transferOf(j, true)).toEqual({ phase: 'delta', pct: 25, doneBytes: 5 * 1024 ** 3, totalBytes: 20 * 1024 ** 3, remainingBytes: 15 * 1024 ** 3, bps: 128 * 1024 ** 2, etaSec: 120 })
    expect(transferOf(j, false)).toBeNull()
    expect(transferOf({ ...j, currentStep: 'replica_idle' }, true)).toBeNull()
    expect(transferOf({ status: 'full_copy', currentStep: 'full_copy', progress: 40, transferSpeed: null }, true)).toMatchObject({ phase: 'full', pct: 40, etaSec: null })
    expect(speedBps('1.5 GB/s')).toBe(1.5 * 1024 ** 3)
    expect(speedBps(null)).toBeNull()
  })
})

describe('replica volume lock', () => {
  it('runs one user at a time, in order, and says who holds it', async () => {
    const order: string[] = []
    let release!: () => void
    const gate = new Promise<void>(r => { release = r })
    const a = withReplicaVolumes('job-1', async () => { order.push('a-start'); await gate; order.push('a-end') }, 'replica pass')
    await Promise.resolve()
    const b = withReplicaVolumes('job-1', async () => { order.push('b') }, 'test copy')
    const c = withReplicaVolumes('job-2', async () => { order.push('other job') })
    await c
    expect(replicaVolumesBusy('job-1')).toBe('replica pass')
    release()
    await Promise.all([a, b])
    expect(order).toEqual(['a-start', 'other job', 'a-end', 'b'])
    expect(replicaVolumesBusy('job-1')).toBeNull()
  })
  it('releases on error', async () => {
    await expect(withReplicaVolumes('job-3', async () => { throw new Error('x') })).rejects.toThrow('x')
    expect(replicaVolumesBusy('job-3')).toBeNull()
    await withReplicaVolumes('job-3', async () => {})
  })
})
