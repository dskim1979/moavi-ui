// MOAVI VMware 모니터링 — vSphere 응답 읽기
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/vmware/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { describe, expect, it } from 'vitest'

import { parseAlarmStates, parseObjects, toDatastore, toHost, toVm } from './monitor'

const prop = (name: string, val: string) => `<propSet><name>${name}</name><val xsi:type="xsd:string">${val}</val></propSet>`

describe('vmware monitor parsing', () => {
  it('reads a host with its usage, cluster and state', () => {
    const xml = `<returnval><objects><obj type="HostSystem">host-10</obj>${prop('name', 'esxi-01')}${prop('parent', 'domain-c7')}${prop('runtime.connectionState', 'connected')}${prop('runtime.powerState', 'poweredOn')}${prop('runtime.inMaintenanceMode', 'false')}${prop('summary.overallStatus', 'yellow')}${prop('summary.quickStats.overallCpuUsage', '20000')}${prop('summary.hardware.cpuMhz', '2500')}${prop('summary.hardware.numCpuCores', '16')}${prop('summary.quickStats.overallMemoryUsage', '1024')}${prop('summary.hardware.memorySize', '4294967296')}</objects></returnval>`
    const [o] = parseObjects(xml)
    const h = toHost(o, new Map([['domain-c7', 'Prod']]))
    expect(h).toMatchObject({ mor: 'host-10', name: 'esxi-01', cluster: 'Prod', status: 'warn', cpuUsedMhz: 20000, cpuTotalMhz: 40000, memUsedBytes: 1024 ** 3, memTotalBytes: 4 * 1024 ** 3, maintenance: false })
  })

  it('shows a standalone ESXi (gray) that is connected and on as ok, a disconnected one as unknown', () => {
    const host = (conn: string) => toHost(parseObjects(`<objects><obj type="HostSystem">ha-host</obj>${prop('name', 'esxi')}${prop('runtime.connectionState', conn)}${prop('runtime.powerState', 'poweredOn')}${prop('summary.overallStatus', 'gray')}</objects>`)[0], new Map())
    expect(host('connected').status).toBe('ok')
    expect(host('disconnected').status).toBe('unknown')
  })

  it('reads a vm and a datastore with its hosts', () => {
    const vm = toVm(parseObjects(`<objects><obj type="VirtualMachine">vm-1</obj>${prop('name', 'a &amp; b')}${prop('runtime.host', 'host-10')}${prop('summary.quickStats.overallCpuUsage', '500')}${prop('summary.runtime.maxCpuUsage', '2000')}</objects>`)[0])
    expect(vm).toMatchObject({ name: 'a & b', host: 'host-10', cpuUsedMhz: 500, cpuMaxMhz: 2000 })
    const ds = toDatastore(parseObjects(`<objects><obj type="Datastore">ds-1</obj>${prop('summary.name', 'ssd')}${prop('summary.capacity', '100')}${prop('summary.freeSpace', '12')}<propSet><name>host</name><val><DatastoreHostMount><key type="HostSystem">host-10</key></DatastoreHostMount></val></propSet></objects>`)[0])
    expect(ds).toMatchObject({ name: 'ssd', capacity: 100, free: 12, hosts: ['host-10'], accessible: true })
  })

  it('keeps only red and yellow alarm states', () => {
    const val = '<AlarmState xsi:type="AlarmState"><key>alarm-7.host-10</key><entity type="HostSystem">host-10</entity><alarm type="Alarm">alarm-7</alarm><overallStatus>red</overallStatus><time>2026-12-04T01:00:00Z</time><acknowledged>false</acknowledged></AlarmState>' +
      '<AlarmState><key>k2</key><entity type="Datastore">ds-1</entity><alarm type="Alarm">alarm-9</alarm><overallStatus>green</overallStatus></AlarmState>'
    expect(parseAlarmStates(val)).toEqual([{ key: 'alarm-7.host-10', entityType: 'HostSystem', entity: 'host-10', alarm: 'alarm-7', status: 'red', time: '2026-12-04T01:00:00Z', acknowledged: false }])
  })
})
