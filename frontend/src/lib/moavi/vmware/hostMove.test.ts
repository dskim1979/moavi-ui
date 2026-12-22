import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/vmware/soap', async orig => ({ ...(await orig<typeof import('@/lib/vmware/soap')>()), soapRequest: vi.fn() }))

import { soapRequest } from '@/lib/vmware/soap'

import {
  buildMoveOptions, checkMove, datastoresFor, isVclsVm, moveStatus, parseCheckResult, parseTaskInfo, readMoveOptions, relocateSpec, startMove, validateTarget, vmotionEnabled,
} from './hostMove'
import type { RawObject } from './monitor'

const vnic = (dev: string) => `<HostVirtualNic><device>${dev}</device><key>key-vim.host.VirtualNic-${dev}</key><portgroup>pg-${dev}</portgroup><spec><ip><dhcp>false</dhcp><ipAddress>10.0.0.${dev.slice(3)}</ipAddress></ip></spec></HostVirtualNic>`
const net = (type: string, sel: string[]) => `<VirtualNicManagerNetConfig><nicType>${type}</nicType><multiSelectAllowed>true</multiSelectAllowed>${sel.map(s => `<selectedVnic>${type}.key-vim.host.VirtualNic-${s}</selectedVnic>`).join('')}</VirtualNicManagerNetConfig>`
const dsRefs = (...m: string[]) => m.map(x => `<ManagedObjectReference type="Datastore">${x}</ManagedObjectReference>`).join('')

const host = (mor: string, parent: string, o: { maint?: boolean; conn?: string; vmotion?: boolean; ds?: string[] } = {}): RawObject => ({
  type: 'HostSystem', mor, props: {
    name: `esx-${mor}`, parent, 'runtime.connectionState': o.conn ?? 'connected', 'runtime.inMaintenanceMode': String(!!o.maint),
    'summary.hardware.memorySize': String(64 * 1024 ** 3), 'summary.quickStats.overallMemoryUsage': String(16 * 1024),
    'config.network.vnic': vnic('vmk0') + vnic('vmk1'), 'config.virtualNicManagerInfo.netConfig': net('management', ['vmk0']) + (o.vmotion === false ? net('vmotion', []) : net('vmotion', ['vmk1'])),
    datastore: dsRefs(...(o.ds ?? ['datastore-1'])),
  },
})
const vmObj: RawObject = { type: 'VirtualMachine', mor: 'vm-42', props: { name: 'web01', 'runtime.host': 'host-1', 'runtime.powerState': 'poweredOn', 'config.hardware.memoryMB': '4096', datastore: dsRefs('datastore-1') } }
const crs: RawObject[] = [
  { type: 'ClusterComputeResource', mor: 'domain-c1', props: { name: 'Prod', resourcePool: 'resgroup-1' } },
  { type: 'ComputeResource', mor: 'domain-s9', props: { name: 'esx-host-9', resourcePool: 'resgroup-9' } },
]
const dss: RawObject[] = [
  { type: 'Datastore', mor: 'datastore-1', props: { 'summary.name': 'ds-local-1', 'summary.type': 'VMFS', 'summary.capacity': '1000', 'summary.freeSpace': '400', 'summary.accessible': 'true' } },
  { type: 'Datastore', mor: 'datastore-2', props: { 'summary.name': 'ds-local-2', 'summary.type': 'VMFS', 'summary.capacity': '2000', 'summary.freeSpace': '1500', 'summary.accessible': 'true' } },
  { type: 'Datastore', mor: 'datastore-3', props: { 'summary.name': 'ds-dead', 'summary.type': 'NFS', 'summary.capacity': '2000', 'summary.freeSpace': '1500', 'summary.accessible': 'false' } },
]
const hosts = [
  host('host-1', 'domain-c1'),
  host('host-2', 'domain-c1', { ds: ['datastore-2', 'datastore-3'] }),
  host('host-3', 'domain-c1', { maint: true }),
  host('host-4', 'domain-c1', { conn: 'disconnected' }),
  host('host-9', 'domain-s9', { vmotion: false, ds: ['datastore-2'] }),
]
const opts = buildMoveOptions(vmObj, hosts, crs, dss)

describe('vmotionEnabled', () => {
  it('reads the vmotion selection from netConfig, not summary', () => {
    expect(vmotionEnabled(vnic('vmk1'), net('vmotion', ['vmk1']))).toBe(true)
    expect(vmotionEnabled(vnic('vmk1'), net('vmotion', []))).toBe(false)
    expect(vmotionEnabled(vnic('vmk1'), net('management', ['vmk1']))).toBe(false)
  })
})

describe('buildMoveOptions', () => {
  it('marks current, maintenance and disconnected hosts as not choosable', () => {
    const by = Object.fromEntries(opts.hosts.map(h => [h.mor, h]))
    expect(by['host-1'].blockers).toEqual(['current'])
    expect(by['host-2'].blockers).toEqual([])
    expect(by['host-3'].blockers).toEqual(['maintenance'])
    expect(by['host-4'].blockers).toEqual(['disconnected'])
    expect(by['host-2'].memFreeBytes).toBe(48 * 1024 ** 3)
    expect(by['host-2'].cluster).toBe('Prod')
    expect(by['host-9'].cluster).toBeNull()
    expect(by['host-9'].vmotion).toBe(false)
    expect(opts.vm.hostName).toBe('esx-host-1')
    expect(opts.hosts[0].mor).toBe('host-1')
  })
  it('offers only datastores the chosen host can reach', () => {
    expect(datastoresFor(opts, 'host-2').map(d => d.mor)).toEqual(['datastore-2'])
    expect(datastoresFor(opts, 'nope')).toEqual([])
  })
})

describe('validateTarget / relocateSpec', () => {
  it('refuses blocked hosts and unreachable datastores', () => {
    expect(validateTarget(opts, { host: 'host-2', datastore: 'datastore-2' })).toBeNull()
    expect(validateTarget(opts, { host: 'host-1', datastore: 'datastore-1' })).toBe('current')
    expect(validateTarget(opts, { host: 'host-3', datastore: 'datastore-1' })).toBe('maintenance')
    expect(validateTarget(opts, { host: 'host-2', datastore: 'datastore-1' })).toBe('datastore')
    expect(validateTarget(opts, { host: 'host-2', datastore: 'datastore-3' })).toBe('datastore')
    expect(validateTarget(opts, { host: 'x"><a', datastore: 'datastore-2' })).toBe('input')
  })
  it('keeps the order datastore → pool → host and adds the pool only across compute resources', () => {
    expect(relocateSpec(opts, { host: 'host-2', datastore: 'datastore-2' })).toBe('<urn:datastore type="Datastore">datastore-2</urn:datastore><urn:host type="HostSystem">host-2</urn:host>')
    const spec = relocateSpec(opts, { host: 'host-9', datastore: 'datastore-2' })
    expect(spec).toBe('<urn:datastore type="Datastore">datastore-2</urn:datastore><urn:pool type="ResourcePool">resgroup-9</urn:pool><urn:host type="HostSystem">host-9</urn:host>')
  })
})

describe('parseCheckResult / parseTaskInfo', () => {
  const result = `<result xsi:type="ArrayOfCheckResult"><CheckResult><vm type="VirtualMachine">vm-42</vm><host type="HostSystem">host-2</host>
    <warning><fault xsi:type="MigrationFeatureNotSupported"></fault><localizedMessage>Migration of virtual machines with snapshots is slower</localizedMessage></warning>
    <error><fault xsi:type="InsufficientHostMemoryCapacityFault"></fault><localizedMessage>Insufficient memory &amp; capacity</localizedMessage></error></CheckResult></result>`
  it('treats any error as a failure and keeps warnings', () => {
    const r = parseCheckResult(result)
    expect(r).toEqual({ ok: false, errors: ['Insufficient memory & capacity'], warnings: ['Migration of virtual machines with snapshots is slower'] })
    expect(parseCheckResult('<result xsi:type="ArrayOfCheckResult"><CheckResult><vm type="VirtualMachine">vm-42</vm></CheckResult></result>').ok).toBe(true)
  })
  it('reads state, progress (maybe absent) and error only for failed tasks', () => {
    expect(parseTaskInfo(`<key>t</key><state>running</state><progress>37</progress>`)).toMatchObject({ state: 'running', progress: 37, error: '' })
    expect(parseTaskInfo(`<state>running</state>`).progress).toBeNull()
    expect(parseTaskInfo(`<state>success</state>${result}`)).toMatchObject({ state: 'success', error: '' })
    expect(parseTaskInfo(`<state>error</state><error><fault xsi:type="InvalidState"></fault><localizedMessage>Busy</localizedMessage></error>`).error).toBe('Busy — InvalidState')
  })
  it('recognises vCLS VMs', () => {
    expect(isVclsVm('vCLS-1a2b')).toBe(true)
    expect(isVclsVm('web-vCLS')).toBe(false)
  })
})

// ---- SOAP calls (soapRequest 흉내) ----
const S = { baseUrl: 'https://vc', cookie: 'c', insecureTLS: false, sessionManager: 'SessionManager', propertyCollector: 'propertyCollector', rootFolder: 'group-d1', isVcenter: true, apiVersion: '7.0.3.0' }
const ret = (text: string) => ({ text })
const props = (type: string, mor: string, p: Record<string, string>) => `<returnval><objects><obj type="${type}">${mor}</obj>${Object.entries(p).map(([k, v]) => `<propSet><name>${k}</name><val>${v}</val></propSet>`).join('')}</objects></returnval>`
const req = vi.mocked(soapRequest)

describe('SOAP flow', () => {
  it('refuses ESXi connected directly', async () => {
    await expect(readMoveOptions({ ...S, isVcenter: false }, 'vm-42', false)).rejects.toThrow(/vCenter/)
  })
  it('refuses vCLS VMs', async () => {
    req.mockReset()
    req.mockResolvedValueOnce(ret(props('VirtualMachine', 'vm-7', { name: 'vCLS-abc', 'runtime.host': 'host-1' })))
    await expect(readMoveOptions(S, 'vm-7', true)).rejects.toThrow(/vCLS/)
  })
  it('pre-check calls CheckRelocate_Task on the provisioning checker and reads the result', async () => {
    req.mockReset()
    req.mockResolvedValueOnce(ret('<returnval><vmProvisioningChecker type="VirtualMachineProvisioningChecker">ProvChecker</vmProvisioningChecker></returnval>'))
      .mockResolvedValueOnce(ret('<returnval type="Task">task-11</returnval>'))
      .mockResolvedValueOnce(ret(props('Task', 'task-11', { info: '<state>success</state><result xsi:type="ArrayOfCheckResult"><CheckResult><warning><localizedMessage>slow</localizedMessage></warning></CheckResult></result>' })))
    const r = await checkMove(S, 'vm-42', opts, { host: 'host-9', datastore: 'datastore-2' }, false, 1)
    expect(r).toEqual({ ok: true, errors: [], warnings: ['slow'] })
    const body = String(req.mock.calls[1][1])
    expect(body).toContain('<urn:_this type="VirtualMachineProvisioningChecker">ProvChecker</urn:_this>')
    expect(body).toContain('<urn:vm type="VirtualMachine">vm-42</urn:vm>')
    expect(body.indexOf('datastore-2')).toBeLessThan(body.indexOf('resgroup-9'))
    expect(body.indexOf('resgroup-9')).toBeLessThan(body.indexOf('host-9'))
  })
  it('does not start a move to a blocked host', async () => {
    req.mockReset()
    await expect(startMove(S, 'vm-42', opts, { host: 'host-3', datastore: 'datastore-1' }, false)).rejects.toThrow()
    expect(req).not.toHaveBeenCalled()
  })
  it('starts RelocateVM_Task on the VM', async () => {
    req.mockReset()
    req.mockResolvedValueOnce(ret('<returnval type="Task">task-12</returnval>'))
    expect(await startMove(S, 'vm-42', opts, { host: 'host-2', datastore: 'datastore-2' }, false)).toBe('task-12')
    expect(String(req.mock.calls[0][1])).toContain('<urn:RelocateVM_Task><urn:_this type="VirtualMachine">vm-42</urn:_this>')
  })
  it('status: done only when the VM is on the target host', async () => {
    req.mockReset()
    req.mockResolvedValueOnce(ret(props('Task', 'task-12', { info: '<state>success</state>' })))
      .mockResolvedValueOnce(ret(props('VirtualMachine', 'vm-42', { name: 'web01', 'runtime.host': 'host-2' })))
    expect(await moveStatus(S, 'vm-42', 'task-12', 'host-2', false)).toEqual({ status: 'done', progress: 100 })
    req.mockResolvedValueOnce(ret(props('Task', 'task-12', { info: '<state>success</state>' })))
      .mockResolvedValueOnce(ret(props('VirtualMachine', 'vm-42', { name: 'web01', 'runtime.host': 'host-1' })))
    expect((await moveStatus(S, 'vm-42', 'task-12', 'host-2', false)).status).toBe('error')
    req.mockResolvedValueOnce(ret(props('Task', 'task-12', { info: '<state>running</state><progress>40</progress>' })))
    expect(await moveStatus(S, 'vm-42', 'task-12', 'host-2', false)).toEqual({ status: 'running', progress: 40 })
    req.mockResolvedValueOnce(ret('<faultstring>ManagedObjectNotFound</faultstring>'))
      .mockResolvedValueOnce(ret(props('VirtualMachine', 'vm-42', { name: 'web01', 'runtime.host': 'host-2' })))
    expect((await moveStatus(S, 'vm-42', 'task-12', 'host-2', false)).status).toBe('done')
  })
})
