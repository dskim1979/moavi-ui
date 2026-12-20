import { describe, expect, it } from 'vitest'

import { autoView, dayBars, externalSite, forHowLong, nocState, pveSite, rowAlert, sortAlerts, sortSites, withAlerts, type NocAlert, type NocSite } from './model'

const NOW = Date.UTC(2026, 11, 19, 12)
const node = (name: string, o: object = {}) => ({ node: name, status: 'online', cpu: 0.2, maxcpu: 10, mem: 40, maxmem: 100, guests: [], ...o })
const pve = (o: object = {}) => pveSite({ id: 'a', name: 'A', status: 'online', latitude: 37.5, longitude: 127, nodes: [node('n1')], ...o }, null)
const row = (o: object = {}) => ({ id: 'x', connection_id: 'a', severity: 'critical', status: 'active', message: 'm', first_seen_at: NOW - 180_000, last_seen_at: NOW, ...o })

describe('sites', () => {
  it('counts guests without templates and weighs CPU by cores', () => {
    const s = pve({ nodes: [node('n1', { cpu: 0.9, maxcpu: 30, guests: [{ status: 'running' }, { status: 'stopped' }, { status: 'stopped', template: true }] }), node('n2', { cpu: 0.1, maxcpu: 10 })] })
    expect([s.vms, s.running, s.cpu, s.mem]).toEqual([2, 1, 70, 40])
    expect(s.hosts.map(h => h.tone)).toEqual(['warn', 'ok'])
  })
  it('is a warning with one server down and offline with all down, without usage figures', () => {
    expect(pve({ nodes: [node('n1'), node('n2', { status: 'offline' })] }).tone).toBe('warn')
    const off = pve({ status: 'offline', nodes: [node('n1', { status: 'offline' })] })
    expect([off.tone, off.cpu, off.mem, off.hosts[0].tone]).toEqual(['off', null, null, 'off'])
  })
  it('counts containers apart from VMs, like the dashboard', () => {
    const s = pve({ nodes: [node('n1', { guests: [{ type: 'qemu', status: 'running' }, { type: 'lxc', status: 'running' }, { type: 'lxc', status: 'stopped' }] })] })
    expect([s.vms, s.running, s.containers, s.containersRunning]).toEqual([1, 1, 2, 1])
    expect(nocState([s], [])).toMatchObject({ vms: 1, running: 1, containers: 2, containersRunning: 1 })
  })
  it('reads VMware hosts, and treats an unreadable connection as offline', () => {
    const s = externalSite({ id: 'v', name: 'V', type: 'vmware', ok: true, monitor: { hosts: [{ name: 'e1', connection: 'connected', cpuUsedMhz: 20, cpuTotalMhz: 100, memUsedBytes: 85, memTotalBytes: 100 }, { name: 'e2', connection: 'notResponding' }], vms: [{ power: 'poweredOn' }, { power: 'poweredOff' }] } })
    expect([s.tone, s.vms, s.running]).toEqual(['warn', 2, 1])
    expect(s.hosts.map(h => h.tone)).toEqual(['warn', 'off'])
    expect(externalSite({ id: 'v', name: 'V', type: 'vmware', ok: false }).tone).toBe('off')
  })
  it('shows the map only with two places apart', () => {
    expect(autoView([pve()])).toBe('hosts')
    expect(autoView([pve(), pve({ id: 'b' })])).toBe('hosts')
    expect(autoView([pve(), pve({ id: 'b', latitude: 35.1, longitude: 129 })])).toBe('map')
    expect(autoView([pve({ latitude: null }), pve({ id: 'b', latitude: null })])).toBe('hosts')
  })
})

describe('alerts', () => {
  it('only lets an open alert be acknowledged', () => {
    expect(rowAlert(row(), true)).toMatchObject({ state: 'open', canAck: true })
    expect(rowAlert(row({ status: 'acknowledged' }), true)).toMatchObject({ state: 'acked', canAck: false })
    expect(rowAlert(row({ status: 'resolved' }), true)).toMatchObject({ state: 'done', canAck: false })
    expect(rowAlert(row(), false).canAck).toBe(false)
  })
  it('never calls it normal while a site is down without an alert', () => {
    const off = pve({ status: 'offline', nodes: [node('n1', { status: 'offline' })] })
    expect(nocState([off], [])).toMatchObject({ tone: 'off', critical: 1, sitesUp: 0 })
    expect(nocState([off], [rowAlert(row(), true)])).toMatchObject({ critical: 1, silentDown: [] })
    expect(nocState([off], [rowAlert(row({ status: 'acknowledged' }), true)]).silentDown).toEqual([])
    expect(nocState([off], [rowAlert(row({ status: 'resolved' }), true)]).silentDown).toHaveLength(1)
    expect(nocState([pve()], [])).toMatchObject({ tone: 'ok', troubled: 0 })
    expect(nocState([pve({ nodes: [node('n1', { mem: 90 })] })], [])).toMatchObject({ tone: 'warn', troubled: 1 })
  })
  it('puts open and severe alerts first', () => {
    const a = (id: string, severity: string, status: string) => rowAlert(row({ id, severity, status }), true)
    expect(sortAlerts([a('1', 'critical', 'resolved'), a('2', 'warning', 'active'), a('3', 'critical', 'active'), a('4', 'critical', 'acknowledged')]).map(x => x.id)).toEqual(['3', '2', '4', '1'])
    expect(sortSites([pve(), pve({ id: 'b', status: 'offline' })]).map((s: NocSite) => s.id)).toEqual(['b', 'a'])
  })
  it('does not show a site with an open alert as normal', () => {
    expect(withAlerts([pve(), pve({ id: 'b' })], [rowAlert(row(), true)]).map(s => s.tone)).toEqual(['warn', 'ok'])
    expect(withAlerts([pve()], [rowAlert(row({ status: 'acknowledged' }), true)])[0].tone).toBe('ok')
    expect(withAlerts([pve()], [rowAlert(row({ severity: 'info' }), true)])[0].tone).toBe('ok')
  })
  it('counts the last 24 hours and leaves out an unknown start', () => {
    const at = (since: number, severity = 'critical') => ({ ...rowAlert(row({ severity }), true), since }) as NocAlert
    const bars = dayBars([at(NOW - 60_000), at(NOW - 23.5 * 3_600_000, 'warning'), at(NOW - 25 * 3_600_000), at(0)], NOW)
    expect(bars[23]).toEqual({ critical: 1, warning: 0 })
    expect(bars[0]).toEqual({ critical: 0, warning: 1 })
    expect(bars.reduce((n, b) => n + b.critical + b.warning, 0)).toBe(2)
  })
  it('says how long', () => {
    expect([30_000, 180_000, 7_200_000, 5 * 86_400_000].map(d => forHowLong(NOW - d, NOW, true))).toEqual(['방금', '3분째', '2시간째', '5일째'])
    expect(forHowLong(0, NOW, true)).toBe('')
  })
})
