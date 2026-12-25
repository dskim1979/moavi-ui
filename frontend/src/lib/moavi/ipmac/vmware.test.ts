// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/ipmac/ 로 복사합니다. 수정은 moavi/overlay 에서.
import { describe, expect, it, vi } from 'vitest'

vi.mock('../vmware/service', () => ({ withVmwareSession: vi.fn() }))

import { parseObjects } from '../vmware/monitor'
import {
  cleanIps, mergeVmNics, normMac, parseDeviceNics, parseGuestNet, parseHostPnics, parseHostVnics, parseUplinks, toAddrHost, toAddrVm,
} from './vmware'

// vim25 RetrievePropertiesEx 응답 모양 (실제 vCenter 8 응답을 줄인 것)
const GUEST_NET = `<val xsi:type="ArrayOfGuestNicInfo">
<GuestNicInfo><network>VM Network</network><ipAddress>192.168.0.50</ipAddress><ipAddress>fe80::250:56ff:feaa:1</ipAddress><ipAddress>2001:db8::50</ipAddress>
<macAddress>00:50:56:aa:00:01</macAddress><connected>true</connected><deviceConfigId>4000</deviceConfigId>
<dnsConfig><dhcp>false</dhcp><hostName>web</hostName><domainName>lan</domainName><ipAddress>8.8.8.8</ipAddress><searchDomain>lan</searchDomain></dnsConfig>
<ipConfig><ipAddress><ipAddress>192.168.0.50</ipAddress><prefixLength>24</prefixLength><origin>manual</origin><state>preferred</state></ipAddress>
<ipAddress><ipAddress>192.168.0.51</ipAddress><prefixLength>24</prefixLength><origin>manual</origin><state>preferred</state></ipAddress>
<ipAddress><ipAddress>fe80::250:56ff:feaa:1</ipAddress><prefixLength>64</prefixLength><state>unknown</state></ipAddress>
<dhcp><ipv6><enable>false</enable></ipv6><ipv4><enable>false</enable></ipv4></dhcp></ipConfig>
<netBIOSConfig xsi:type="NetBIOSConfigInfo"><mode>enabledViaDHCP</mode></netBIOSConfig></GuestNicInfo>
<GuestNicInfo><network>dvPG-Backup</network><ipAddress>10.10.0.5</ipAddress><ipAddress>127.0.0.1</ipAddress><macAddress>00:50:56:aa:00:02</macAddress><connected>true</connected><deviceConfigId>4001</deviceConfigId></GuestNicInfo>
<GuestNicInfo><ipAddress>172.17.0.1</ipAddress><macAddress>02:42:ac:11:00:01</macAddress><connected>true</connected><deviceConfigId>-1</deviceConfigId></GuestNicInfo>
</val>`

const DEVICES = `<val xsi:type="ArrayOfVirtualDevice">
<VirtualDevice xsi:type="VirtualIDEController"><key>200</key><deviceInfo><label>IDE 0</label><summary>IDE 0</summary></deviceInfo><busNumber>0</busNumber></VirtualDevice>
<VirtualDevice xsi:type="VirtualDisk"><key>2000</key><deviceInfo><label>Hard disk 1</label><summary>16,777,216 KB</summary></deviceInfo></VirtualDevice>
<VirtualDevice xsi:type="VirtualVmxnet3"><key>4000</key><deviceInfo><label>Network adapter 1</label><summary>VM Network</summary></deviceInfo>
<backing xsi:type="VirtualEthernetCardNetworkBackingInfo"><deviceName>VM Network</deviceName><useAutoDetect>false</useAutoDetect><network type="Network">network-13</network></backing>
<connectable><startConnected>true</startConnected><allowGuestControl>true</allowGuestControl><connected>true</connected></connectable>
<slotInfo xsi:type="VirtualDevicePciBusSlotInfo"><pciSlotNumber>160</pciSlotNumber></slotInfo><controllerKey>100</controllerKey><unitNumber>7</unitNumber>
<addressType>assigned</addressType><macAddress>00:50:56:aa:00:01</macAddress><wakeOnLanEnabled>true</wakeOnLanEnabled></VirtualDevice>
<VirtualDevice xsi:type="VirtualE1000e"><key>4001</key><deviceInfo><label>Network adapter 2</label><summary>DVSwitch: 50 2c 7a 8e</summary></deviceInfo>
<backing xsi:type="VirtualEthernetCardDistributedVirtualPortBackingInfo"><port><switchUuid>50 2c 7a 8e</switchUuid><portgroupKey>dvportgroup-21</portgroupKey><portKey>8</portKey></port></backing>
<addressType>assigned</addressType><macAddress>00:50:56:AA:00:02</macAddress></VirtualDevice>
<VirtualDevice xsi:type="VirtualVmxnet3"><key>4002</key><deviceInfo><label>Network adapter 3</label><summary>Isolated</summary></deviceInfo>
<addressType>manual</addressType><macAddress>00:50:56:aa:00:03</macAddress></VirtualDevice>
</val>`

const VNIC = `<val xsi:type="ArrayOfHostVirtualNic">
<HostVirtualNic><device>vmk0</device><key>key-vim.host.VirtualNic-vmk0</key><portgroup>Management Network</portgroup>
<spec><ip><dhcp>false</dhcp><ipAddress>192.168.0.10</ipAddress><subnetMask>255.255.255.0</subnetMask>
<ipV6Config><ipV6Address><ipAddress>fe80::ae1f:6bff:fe01:1</ipAddress><prefixLength>64</prefixLength><origin>other</origin><dadState>preferred</dadState></ipV6Address>
<ipV6Address><ipAddress>2001:db8::10</ipAddress><prefixLength>64</prefixLength><origin>manual</origin><dadState>preferred</dadState></ipV6Address>
<autoConfigurationEnabled>false</autoConfigurationEnabled><dhcpV6Enabled>false</dhcpV6Enabled></ipV6Config></ip>
<mac>ac:1f:6b:01:00:01</mac><portgroup>Management Network</portgroup><mtu>1500</mtu><tsoEnabled>true</tsoEnabled><netStackInstanceKey>defaultTcpipStack</netStackInstanceKey></spec>
<port>key-vim.host.PortGroup.Port-33554436</port></HostVirtualNic>
<HostVirtualNic><device>vmk1</device><key>key-vim.host.VirtualNic-vmk1</key><portgroup></portgroup>
<spec><ip><dhcp>false</dhcp><ipAddress>10.20.0.10</ipAddress><subnetMask>255.255.255.0</subnetMask></ip><mac>00:50:56:6b:00:11</mac>
<distributedVirtualPort><switchUuid>50 2c 7a 8e</switchUuid><portgroupKey>dvportgroup-30</portgroupKey><portKey>12</portKey><connectionCookie>1</connectionCookie></distributedVirtualPort>
<mtu>9000</mtu></spec></HostVirtualNic>
</val>`

const PNIC = `<val xsi:type="ArrayOfPhysicalNic">
<PhysicalNic><key>key-vim.host.PhysicalNic-vmnic0</key><device>vmnic0</device><pci>0000:03:00.0</pci><driver>ntg3</driver>
<linkSpeed><speedMb>1000</speedMb><duplex>true</duplex></linkSpeed><validLinkSpecification><speedMb>1000</speedMb><duplex>true</duplex></validLinkSpecification>
<spec><linkSpeed><speedMb>1000</speedMb><duplex>true</duplex></linkSpeed></spec><wakeOnLanSupported>false</wakeOnLanSupported><mac>ac:1f:6b:01:00:aa</mac></PhysicalNic>
<PhysicalNic><key>key-vim.host.PhysicalNic-vmnic1</key><device>vmnic1</device><pci>0000:03:00.1</pci><driver>ntg3</driver><mac>ac:1f:6b:01:00:ab</mac></PhysicalNic>
<PhysicalNic><key>key-vim.host.PhysicalNic-vmnic2</key><device>vmnic2</device><mac>ac:1f:6b:01:00:ac</mac></PhysicalNic>
</val>`

const VSWITCH = `<val xsi:type="ArrayOfHostVirtualSwitch"><HostVirtualSwitch><name>vSwitch0</name><key>key-vim.host.VirtualSwitch-vSwitch0</key><numPorts>2560</numPorts>
<portgroup>key-vim.host.PortGroup-Management Network</portgroup><pnic>key-vim.host.PhysicalNic-vmnic0</pnic>
<spec><numPorts>128</numPorts><bridge xsi:type="HostVirtualSwitchBondBridge"><nicDevice>vmnic0</nicDevice></bridge>
<policy><nicTeaming><nicOrder><activeNic>vmnic0</activeNic></nicOrder></nicTeaming></policy><mtu>1500</mtu></spec></HostVirtualSwitch></val>`

const PROXY = `<val xsi:type="ArrayOfHostProxySwitch"><HostProxySwitch><dvsUuid>50 2c 7a 8e</dvsUuid><dvsName>DSwitch-Prod</dvsName><key>50 2c 7a 8e</key>
<numPorts>512</numPorts><uplinkPort><key>16</key><value>Uplink 1</value></uplinkPort><pnic>key-vim.host.PhysicalNic-vmnic1</pnic>
<spec><backing xsi:type="DistributedVirtualSwitchHostMemberPnicBacking"><pnicSpec><pnicDevice>vmnic1</pnicDevice><uplinkPortKey>16</uplinkPortKey></pnicSpec></backing></spec></HostProxySwitch></val>`

const prop = (name: string, val: string) => `<propSet><name>${name}</name>${val}</propSet>`
const response = (objects: string) => `<?xml version="1.0" encoding="UTF-8"?><soapenv:Envelope><soapenv:Body><RetrievePropertiesExResponse xmlns="urn:vim25"><returnval>${objects}</returnval></RetrievePropertiesExResponse></soapenv:Body></soapenv:Envelope>`

describe('MAC · IP 정리', () => {
  it('MAC 은 대문자 콜론 형식, 형식이 아니면 빈 값', () => {
    expect(normMac('00:50:56:aa:00:01')).toBe('00:50:56:AA:00:01')
    expect(normMac('00-50-56-AA-00-01')).toBe('00:50:56:AA:00:01')
    expect(normMac('')).toBe('')
    expect(normMac('00:50:56:aa:00')).toBe('')
    expect(normMac('zz:50:56:aa:00:01')).toBe('')
  })
  it('루프백 · 링크 로컬 빼고 접두사 떼고 중복 없이', () => {
    expect(cleanIps(['192.168.0.5', '127.0.0.1', 'fe80::1', '169.254.1.1', '192.168.0.5/24', '::1', '2001:db8::1', 'x'])).toEqual(['192.168.0.5', '2001:db8::1'])
  })
})

describe('VM guest.net', () => {
  it('맨 위 ipAddress 와 ipConfig 안 겹친 ipAddress 를 모두, DNS 서버는 빼고', () => {
    const g = parseGuestNet(GUEST_NET)
    expect(g).toHaveLength(3)
    expect(g[0]).toEqual({ mac: '00:50:56:AA:00:01', ips: ['192.168.0.50', '2001:db8::50', '192.168.0.51'], network: 'VM Network', deviceKey: 4000 })
    expect(g[1]).toEqual({ mac: '00:50:56:AA:00:02', ips: ['10.10.0.5'], network: 'dvPG-Backup', deviceKey: 4001 })
    expect(g[2].deviceKey).toBe(-1)
  })
  it('Tools 가 없으면 빈 배열', () => {
    expect(parseGuestNet('')).toEqual([])
    expect(parseGuestNet('<val xsi:type="ArrayOfGuestNicInfo"></val>')).toEqual([])
  })
})

describe('VM 장치 목록', () => {
  it('이더넷 카드만, 장치 순서대로, 키 · 이름 · MAC · 분산 포트 그룹 키', () => {
    expect(parseDeviceNics(DEVICES)).toEqual([
      { key: 4000, label: 'Network adapter 1', mac: '00:50:56:AA:00:01', network: 'VM Network' },
      { key: 4001, label: 'Network adapter 2', mac: '00:50:56:AA:00:02', network: 'DVSwitch: 50 2c 7a 8e', portgroupKey: 'dvportgroup-21' },
      { key: 4002, label: 'Network adapter 3', mac: '00:50:56:AA:00:03', network: 'Isolated' },
    ])
  })
})

describe('VM 카드 합치기', () => {
  const devices = parseDeviceNics(DEVICES)
  const guest = parseGuestNet(GUEST_NET)
  it('카드 하나당 하나, MAC 으로 IP 붙이고 게스트 안쪽 인터페이스(-1)는 뺌', () => {
    const nics = mergeVmNics(devices, guest, new Map([['dvportgroup-21', 'PG-Backup']]))
    expect(nics).toEqual([
      { mac: '00:50:56:AA:00:01', ips: ['192.168.0.50', '2001:db8::50', '192.168.0.51'], network: 'VM Network', label: 'Network adapter 1' },
      { mac: '00:50:56:AA:00:02', ips: ['10.10.0.5'], network: 'PG-Backup', label: 'Network adapter 2' },
      { mac: '00:50:56:AA:00:03', ips: [], network: 'Isolated', label: 'Network adapter 3' },
    ])
  })
  it('포트 그룹 이름을 못 찾으면 Tools 가 알려 준 이름', () => {
    expect(mergeVmNics(devices, guest)[1].network).toBe('dvPG-Backup')
    expect(mergeVmNics(devices, [])[1].network).toBe('DVSwitch: 50 2c 7a 8e')
  })
  it('Tools 가 없으면 IP 없이 MAC · 네트워크만', () => {
    expect(mergeVmNics(devices, []).map(n => n.ips)).toEqual([[], [], []])
  })
  it('장치에 없는 게스트 카드(deviceConfigId 없음)는 이름 없이 붙임', () => {
    const extra = parseGuestNet('<val><GuestNicInfo><ipAddress>10.9.9.9</ipAddress><macAddress>00:50:56:aa:00:09</macAddress></GuestNicInfo></val>')
    expect(mergeVmNics(devices, extra).at(-1)).toEqual({ mac: '00:50:56:AA:00:09', ips: ['10.9.9.9'], network: '', label: '' })
  })
})

describe('호스트 카드', () => {
  it('vmk: IPv4 · IPv6(링크 로컬 빼고) · MAC · 포트 그룹, 분산 스위치면 포트 그룹 키', () => {
    expect(parseHostVnics(VNIC)).toEqual([
      { mac: 'AC:1F:6B:01:00:01', ips: ['192.168.0.10', '2001:db8::10'], network: 'Management Network', label: 'vmk0', role: 'mgmt' },
      { mac: '00:50:56:6B:00:11', ips: ['10.20.0.10'], network: '', label: 'vmk1', role: 'mgmt', portgroupKey: 'dvportgroup-30' },
    ])
  })
  it('vmnic: MAC, IP 없음, 붙은 스위치 이름 (표준 · 분산), 안 붙었으면 빈 값', () => {
    const up = parseUplinks(VSWITCH, PROXY)
    expect([...up]).toEqual([['key-vim.host.PhysicalNic-vmnic0', 'vSwitch0'], ['key-vim.host.PhysicalNic-vmnic1', 'DSwitch-Prod']])
    expect(parseHostPnics(PNIC, up)).toEqual([
      { mac: 'AC:1F:6B:01:00:AA', ips: [], network: 'vSwitch0', label: 'vmnic0', role: 'phys' },
      { mac: 'AC:1F:6B:01:00:AB', ips: [], network: 'DSwitch-Prod', label: 'vmnic1', role: 'phys' },
      { mac: 'AC:1F:6B:01:00:AC', ips: [], network: '', label: 'vmnic2', role: 'phys' },
    ])
  })
})

describe('RetrievePropertiesEx 응답 전체', () => {
  it('호스트 · VM 의 id 는 MOR, VM 의 hostId 는 runtime.host', () => {
    const xml = response(
      `<objects><obj type="HostSystem">host-10</obj>${prop('config.network.pnic', PNIC)}${prop('config.network.proxySwitch', PROXY)}` +
      `${prop('config.network.vnic', VNIC)}${prop('config.network.vswitch', VSWITCH)}${prop('name', '<val xsi:type="xsd:string">esx01.lan</val>')}</objects>` +
      `<objects><obj type="VirtualMachine">vm-42</obj>${prop('config.hardware.device', DEVICES)}${prop('config.template', '<val xsi:type="xsd:boolean">false</val>')}` +
      `${prop('guest.net', GUEST_NET)}${prop('name', '<val xsi:type="xsd:string">web &amp; api</val>')}${prop('runtime.host', '<val type="HostSystem" xsi:type="ManagedObjectReference">host-10</val>')}</objects>` +
      `<objects><obj type="VirtualMachine">vm-43</obj>${prop('config.hardware.device', DEVICES)}${prop('name', '<val xsi:type="xsd:string">no-tools</val>')}${prop('runtime.host', '<val type="HostSystem" xsi:type="ManagedObjectReference">host-10</val>')}</objects>`,
    )
    const [host, vm, bare] = parseObjects(xml)
    const pg = new Map([['dvportgroup-21', 'PG-Backup'], ['dvportgroup-30', 'PG-vMotion']])
    const h = toAddrHost(host, pg)
    expect(h.id).toBe('host-10')
    expect(h.name).toBe('esx01.lan')
    expect(h.nics.map(n => [n.label, n.role, n.network])).toEqual([
      ['vmk0', 'mgmt', 'Management Network'], ['vmk1', 'mgmt', 'PG-vMotion'],
      ['vmnic0', 'phys', 'vSwitch0'], ['vmnic1', 'phys', 'DSwitch-Prod'], ['vmnic2', 'phys', ''],
    ])
    expect(h.nics.some(n => 'portgroupKey' in n)).toBe(false)
    const v = toAddrVm(vm, pg)
    expect(v).toMatchObject({ id: 'vm-42', name: 'web & api', hostId: 'host-10' })
    expect(v.nics.map(n => n.ips.length)).toEqual([3, 1, 0])
    const b = toAddrVm(bare)
    expect(b.nics.map(n => n.mac)).toEqual(['00:50:56:AA:00:01', '00:50:56:AA:00:02', '00:50:56:AA:00:03'])
    expect(b.nics.every(n => n.ips.length === 0)).toBe(true)
  })
})
