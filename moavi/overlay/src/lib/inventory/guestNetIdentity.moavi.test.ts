// MOAVI: VM 안 컨테이너 카드(docker0 · veth · cni …)의 IP·MAC 은 빼고 실제 가상 NIC 만 (rebrand-moavi.py MOAVI-IPMAC)
import { describe, expect, it } from 'vitest'

import { extractLiveAddresses } from './guestNetIdentity'

const agent = {
  result: [
    { name: 'lo', 'hardware-address': '00:00:00:00:00:00', 'ip-addresses': [{ 'ip-address': '127.0.0.1' }] },
    { name: 'eth0', 'hardware-address': 'bc:24:11:aa:bb:cc', 'ip-addresses': [{ 'ip-address': '192.168.0.50', prefix: 24 }] },
    { name: 'docker0', 'hardware-address': '02:42:ac:11:00:01', 'ip-addresses': [{ 'ip-address': '172.17.0.1', prefix: 16 }] },
    { name: 'br-1a2b3c4d5e6f', 'hardware-address': '02:42:0a:00:00:01', 'ip-addresses': [{ 'ip-address': '172.18.0.1' }] },
    { name: 'veth12ab', 'hardware-address': '6a:11:22:33:44:55', 'ip-addresses': [] },
    { name: 'cni0', 'hardware-address': '0a:58:0a:f4:00:01', 'ip-addresses': [{ 'ip-address': '10.244.0.1' }] },
  ],
}

describe('게스트 에이전트 주소 — 컨테이너 카드 빼기', () => {
  it('설정 MAC 이 있으면 그 카드만', () => {
    const r = extractLiveAddresses(agent, ['BC:24:11:AA:BB:CC'])
    expect(r.ips).toEqual(['192.168.0.50'])
    expect(r.macs).toEqual(['BC:24:11:AA:BB:CC'])
  })

  it('설정 MAC 을 모르면 이름으로 컨테이너·가상 브리지 카드를 뺌', () => {
    const r = extractLiveAddresses(agent)
    expect(r.ips).toEqual(['192.168.0.50'])
    expect(r.macs).toEqual(['BC:24:11:AA:BB:CC'])
  })

  it('VLAN 하위 카드처럼 MAC 이 같은 카드는 남김', () => {
    const r = extractLiveAddresses({ result: [
      { name: 'eth0', 'hardware-address': 'bc:24:11:aa:bb:cc', 'ip-addresses': [{ 'ip-address': '192.168.0.50' }] },
      { name: 'eth0.100', 'hardware-address': 'bc:24:11:aa:bb:cc', 'ip-addresses': [{ 'ip-address': '10.100.0.5' }] },
    ] }, ['bc-24-11-aa-bb-cc'])
    expect(r.ips.sort()).toEqual(['10.100.0.5', '192.168.0.50'])
  })
})

describe('게스트 에이전트 주소 — 설정에 없는 실제 카드', () => {
  it('설정 MAC 카드에 IP 가 없으면 이름으로만 거름 (PCI 패스스루 등)', () => {
    const r = extractLiveAddresses({ result: [
      { name: 'ens1f0', 'hardware-address': '3c:ec:ef:00:00:01', 'ip-addresses': [{ 'ip-address': '192.168.10.5' }] },
      { name: 'docker0', 'hardware-address': '02:42:ac:11:00:01', 'ip-addresses': [{ 'ip-address': '172.17.0.1' }] },
    ] }, ['BC:24:11:AA:BB:CC'])
    expect(r.ips).toEqual(['192.168.10.5'])
  })
})
