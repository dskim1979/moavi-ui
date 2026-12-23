// 이중화 화면 구성 — 입력 확인 (서버 도구 moavi-ha 도 같은 규칙으로 한 번 더 확인)
import { describe, expect, it } from 'vitest'

import { checkProvision, checkSetup, isCidr, isEnrollCode, isIpv4, sameSubnet, tokenHash } from './jobs'
import { pveSshKeys, vmCreateParams, vmMarker } from './provision'

describe('IP 형식', () => {
  it('accepts only plain IPv4', () => {
    expect(['1.2.3.4', '255.255.255.255', '10.0.0.1'].every(isIpv4)).toBe(true)
    expect(['256.1.1.1', '01.2.3.4', '1.2.3', '1.2.3.4;rm -rf /', '1.2.3.4 ', '$(id)', '', null].some(isIpv4)).toBe(false)
    expect(isCidr('192.168.0.150/24')).toBe(true)
    expect(isCidr('192.168.0.150')).toBe(false)
    expect(isCidr('192.168.0.150/33')).toBe(false)
    expect(sameSubnet('192.168.0.150', '192.168.0.191', 24)).toBe(true)
    expect(sameSubnet('192.168.0.150', '192.168.1.191', 24)).toBe(false)
  })
})

describe('checkSetup', () => {
  it('keeps clean values and refuses shell-looking input', () => {
    expect(checkSetup({ vip: '192.168.0.192/24', peer: '192.168.0.191' })).toEqual({ vip: '192.168.0.192/24', peer: '192.168.0.191' })
    expect('error' in checkSetup({ vip: '192.168.0.192/24', peer: '192.168.0.191; reboot' })).toBe(true)
    expect('error' in checkSetup({ vip: '192.168.0.192/24', peer: '192.168.0.191', iface: 'eth0 && id' })).toBe(true)
    expect('error' in checkSetup({ vip: '192.168.0.191/24', peer: '192.168.0.191' })).toBe(true)          // 가상 IP = 대기 서버
    expect('error' in checkSetup({ vip: '10.0.0.5/24', peer: '192.168.0.191' })).toBe(true)                // 다른 망
    expect('error' in checkSetup({ vip: '192.168.0.192/24', peer: '192.168.0.191', witness: 'gw' })).toBe(true)
  })
})

const P = { connectionId: 'c1', node: 'pve1', storage: 'local-lvm', bridge: 'vmbr0', vmIp: '192.168.0.191/24', gateway: '192.168.0.1', vip: '192.168.0.192/24' }

describe('checkProvision', () => {
  it('fills defaults and checks every field', () => {
    const v = checkProvision(P) as any
    expect(v).toMatchObject({ cores: 4, memoryMb: 8192, diskGb: 80, name: 'moavi-standby' })
    expect('error' in checkProvision({ ...P, gateway: '10.0.0.1' })).toBe(true)
    expect('error' in checkProvision({ ...P, vlan: 5000 })).toBe(true)
    expect('error' in checkProvision({ ...P, memoryMb: 1024 })).toBe(true)
    expect('error' in checkProvision({ ...P, storage: 'local lvm' })).toBe(true)
    expect('error' in checkProvision({ ...P, imageVolid: 'local:import/x.qcow2;id' })).toBe(true)
    expect('error' in checkProvision({ ...P, vip: '192.168.0.191/24' })).toBe(true)
  })

  it('builds the VM: new VMID only, marker in the description, cloud-init key and IP', () => {
    const v = checkProvision({ ...P, vlan: 20 }) as any
    const q = vmCreateParams(v, 123, 'local:import/u.qcow2', 'ssh-ed25519 AAAA moavi-ha@primary', 7) as any
    expect(q.vmid).toBe(123)
    expect(q.description).toContain(vmMarker(7))
    expect(q.scsi0).toBe('local-lvm:0,import-from=local:import/u.qcow2,discard=on,iothread=1')
    expect(q.net0).toBe('virtio,bridge=vmbr0,tag=20')
    expect(q.ipconfig0).toBe('ip=192.168.0.191/24,gw=192.168.0.1')
    expect(decodeURIComponent(q.sshkeys)).toBe('ssh-ed25519 AAAA moavi-ha@primary\n')
    expect(pveSshKeys('a b')).toBe('a%20b%0A')
  })
})

it('enrollment code and token shapes', () => {
  expect(isEnrollCode('MHA1.' + 'a'.repeat(80))).toBe(true)
  expect(isEnrollCode('MHA1.' + 'a'.repeat(80) + ';x')).toBe(false)
  expect(tokenHash('x')).toMatch(/^[0-9a-f]{64}$/)
})
