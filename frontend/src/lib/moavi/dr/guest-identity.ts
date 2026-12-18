// MOAVI 사이트 복구 · 다른 하이퍼바이저 보호 — 테스트 VM 의 새 MAC · IP · 호스트 이름
//  - MAC: 테스트 VM 은 항상 새 MAC (복제본·운영 VM 과 겹치지 않게). 운영 전환 때 원본 MAC 으로 되돌릴 수 있음
//  - IP · 호스트 이름: 노드의 virt-customize 로 첫 부팅 스크립트를 넣어, 게스트가 켜질 때 그 MAC 의 NIC 에 적용
//     Linux  : NetworkManager · netplan · ifupdown(/etc/network/interfaces) · RHEL ifcfg, cloud-init 의 네트워크 덮어쓰기는 끔
//     Windows: PowerShell (New-NetIPAddress · Set-DnsClientServerAddress · Rename-Computer 뒤 다시 시작)
//  IPv4 만. 도메인 가입 Windows 는 도메인 계정 없이 이름을 바꾸면 로컬 이름만 바뀜
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/dr/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { randomBytes } from 'node:crypto'

export type NicIdentity = { index: number; address: string; prefix: number; gateway?: string | null; dns?: string[] }
export type GuestIdentity = { hostname?: string | null; nics?: NicIdentity[] }

const IPV4 = /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/
// RFC 1123 이름 (Windows NetBIOS 는 15자까지 — 넘으면 Windows 가 잘라 씀)
const HOST = /^(?=.{1,63}$)[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?$/

/** 들어온 값 검사 — 빈 것은 null, 틀리면 Error */
export function parseGuestIdentity(v: unknown): GuestIdentity | null {
  if (!v || typeof v !== 'object') return null
  const s = v as Record<string, any>
  const out: GuestIdentity = {}
  const hn = typeof s.hostname === 'string' ? s.hostname.trim() : ''
  if (hn) {
    if (!HOST.test(hn)) throw new Error(`Invalid host name: ${hn}`)
    out.hostname = hn
  }
  const nics: NicIdentity[] = []
  for (const n of Array.isArray(s.nics) ? s.nics : []) {
    const address = String(n?.address ?? '').trim()
    if (!address) continue
    const index = Number(n.index), prefix = Number(n.prefix)
    if (!Number.isInteger(index) || index < 0 || index > 31) throw new Error('Invalid NIC index')
    if (!IPV4.test(address)) throw new Error(`Invalid IPv4 address: ${address}`)
    if (!Number.isInteger(prefix) || prefix < 1 || prefix > 32) throw new Error(`Invalid prefix length for ${address}`)
    const gateway = String(n.gateway ?? '').trim()
    if (gateway && !IPV4.test(gateway)) throw new Error(`Invalid gateway: ${gateway}`)
    const dns = (Array.isArray(n.dns) ? n.dns : String(n.dns ?? '').split(/[\s,]+/)).map((x: unknown) => String(x).trim()).filter(Boolean)
    for (const d of dns) if (!IPV4.test(d)) throw new Error(`Invalid DNS server: ${d}`)
    if (nics.some(x => x.index === index)) throw new Error(`NIC ${index} given twice`)
    nics.push({ index, address, prefix, gateway: gateway || null, dns: dns.slice(0, 3) })
  }
  if (nics.length) out.nics = nics
  return out.hostname || out.nics ? out : null
}

/** 새 MAC — Proxmox 가 쓰는 BC:24:11 대역, 로컬 관리 비트 없이 (PVE 가 만드는 것과 같은 모양) */
export function newMac(): string {
  const b = randomBytes(3)
  return ['BC', '24', '11', ...[...b].map(x => x.toString(16).padStart(2, '0').toUpperCase())].join(':')
}

/** NIC 값의 MAC 바꾸기 ("virtio=AA:..,bridge=vmbr0" → "virtio=<mac>,bridge=vmbr0") */
export function withMac(net: string, mac: string): string {
  // PVE 는 'virtio=MAC,…' 와 'model=virtio,macaddr=MAC,…' (또는 'virtio,macaddr=…') 둘 다 씀 — 복제본 VM 은 뒤의 꼴.
  // 모델 자리에 MAC 을 넣고 macaddr 를 남겨 두면 PVE 가 'duplicate key … macaddr' 로 거절함
  const parts = net.split(',').filter(Boolean)
  const modelPart = parts.find(p => p.startsWith('model='))
  // 모델 자리: 'model=virtio' 가 있으면 그것, 없으면 첫 칸 ('virtio=MAC' 또는 'virtio')
  const head = modelPart ?? parts[0]
  const name = modelPart ? modelPart.slice('model='.length) : parts[0].split('=')[0]
  const rest = parts.filter(p => p !== head && !p.startsWith('macaddr='))
  return [`${name}=${mac}`, ...rest].join(',')
}

/** NIC 값의 MAC */
export function macOf(net: string): string | null {
  const parts = net.split(',')
  const m = parts.find(p => p.startsWith('macaddr='))?.match(/=([0-9A-Fa-f:]{17})$/) ?? parts[0].match(/=([0-9A-Fa-f:]{17})$/)
  return m ? m[1].toUpperCase() : null
}

export type TestNetwork = {
  mode: 'down' | 'bridge' | 'map'; bridge?: string | null; vlan?: number | null
  /** mode 'map': 원본 포트그룹마다 테스트용 브리지 (없는 포트그룹은 끊음) */
  map?: Array<{ source: string; mode: 'down' | 'bridge'; bridge?: string | null; vlan?: number | null }>
}

/** NIC 하나에 쓸 테스트 네트워크 — 대응표면 그 NIC 의 원본 포트그룹으로 찾음 */
export function testNetworkFor(network: TestNetwork, sourceNetwork?: string | null): TestNetwork {
  if (network.mode !== 'map') return network
  const row = sourceNetwork ? network.map?.find(r => r.source === sourceNetwork) : undefined
  return row && row.mode === 'bridge' && row.bridge ? { mode: 'bridge', bridge: row.bridge, vlan: row.vlan ?? null } : { mode: 'down' }
}

/** 테스트 VM 의 NIC 값 — 새 MAC, 고른 브리지·VLAN (없으면 원래 것), 끊음이면 link_down, 방화벽 끔 */
export function testNet(net: string, mac: string, network: TestNetwork): string {
  const [head, ...rest] = withMac(net, mac).split(',')
  let kept = rest.filter(p => !/^(firewall|link_down)=/.test(p))
  if (network.mode === 'bridge' && network.bridge) {
    kept = kept.filter(p => !/^(bridge|tag)=/.test(p))
    kept = [`bridge=${network.bridge}`, ...(network.vlan ? [`tag=${network.vlan}`] : []), ...kept]
  }
  if (network.mode === 'down') kept.push('link_down=1')
  return [head, ...kept].join(',')
}

const sq = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`

/** Linux 첫 부팅 스크립트 (sh) — nics 는 { mac, … } */
export function linuxIdentityScript(id: GuestIdentity, macs: string[]): string {
  const nics = (id.nics ?? []).filter(n => macs[n.index]).map(n => ({ ...n, mac: macs[n.index].toLowerCase() }))
  const L: string[] = [
    '#!/bin/sh',
    '# MOAVI: 사이트 복구 테스트 VM — 새 IP·호스트 이름 (첫 부팅 한 번)',
    'exec >> /var/log/moavi-dr-identity.log 2>&1',
    'set -x',
    'ifname_of() { for d in /sys/class/net/*; do [ "$(cat "$d/address" 2>/dev/null)" = "$1" ] && { basename "$d"; return; }; done; }',
    'wait_if() { i=0; while [ $i -lt 60 ]; do n=$(ifname_of "$1"); [ -n "$n" ] && { echo "$n"; return; }; sleep 2; i=$((i+1)); done; }',
  ]
  if (id.hostname) {
    const h = sq(id.hostname)
    L.push(
      `HN=${h}`,
      'if command -v hostnamectl >/dev/null 2>&1; then hostnamectl set-hostname "$HN"; else echo "$HN" > /etc/hostname; hostname "$HN"; fi',
      'if grep -q "^127\\.0\\.1\\.1" /etc/hosts; then sed -i "s/^127\\.0\\.1\\.1.*/127.0.1.1\\t$HN/" /etc/hosts; else echo "127.0.1.1\\t$HN" >> /etc/hosts; fi',
    )
  }
  if (nics.length) {
    L.push(
      '# cloud-init 이 다음 부팅에 네트워크를 다시 쓰지 않게',
      '[ -d /etc/cloud/cloud.cfg.d ] && echo "network: {config: disabled}" > /etc/cloud/cloud.cfg.d/99-moavi-dr.cfg',
      'NM=0; command -v nmcli >/dev/null 2>&1 && systemctl is-active -q NetworkManager && NM=1',
      'NP=0; [ $NM = 0 ] && command -v netplan >/dev/null 2>&1 && [ -d /etc/netplan ] && NP=1',
      'if [ $NP = 1 ]; then mkdir -p /etc/netplan/moavi-dr-backup; mv /etc/netplan/*.yaml /etc/netplan/moavi-dr-backup/ 2>/dev/null; printf "network:\\n  version: 2\\n  ethernets:\\n" > /etc/netplan/99-moavi-dr.yaml; chmod 600 /etc/netplan/99-moavi-dr.yaml; fi',
      'IFUP=0; [ $NM = 0 ] && [ $NP = 0 ] && [ -f /etc/network/interfaces ] && IFUP=1',
      'if [ $IFUP = 1 ]; then cp /etc/network/interfaces /etc/network/interfaces.moavi-dr-backup; printf "auto lo\\niface lo inet loopback\\n" > /etc/network/interfaces; fi',
    )
    for (const n of nics) {
      const dns = (n.dns ?? []).join(' ')
      L.push(
        `IF=$(wait_if ${sq(n.mac)})`,
        `if [ -n "$IF" ]; then`,
        `  if [ $NM = 1 ]; then`,
        `    nmcli -g UUID,DEVICE con show | while IFS=: read u d; do [ "$d" = "$IF" ] && nmcli con delete "$u"; done`,
        `    nmcli con add type ethernet ifname "$IF" con-name "moavi-$IF" ipv4.method manual ipv4.addresses ${sq(`${n.address}/${n.prefix}`)}${n.gateway ? ` ipv4.gateway ${sq(n.gateway)}` : ''}${dns ? ` ipv4.dns ${sq(dns)}` : ''} ipv6.method ignore && nmcli con up "moavi-$IF"`,
        `  elif [ $NP = 1 ]; then`,
        `    printf "    %s:\\n      dhcp4: false\\n      addresses: [${n.address}/${n.prefix}]\\n" "$IF" >> /etc/netplan/99-moavi-dr.yaml`,
        ...(n.gateway ? [`    printf "      routes:\\n        - to: default\\n          via: ${n.gateway}\\n" >> /etc/netplan/99-moavi-dr.yaml`] : []),
        ...(dns ? [`    printf "      nameservers:\\n        addresses: [${(n.dns ?? []).join(', ')}]\\n" >> /etc/netplan/99-moavi-dr.yaml`] : []),
        `  elif [ $IFUP = 1 ]; then`,
        `    printf "auto %s\\niface %s inet static\\n  address ${n.address}/${n.prefix}\\n${n.gateway ? `  gateway ${n.gateway}\\n` : ''}${dns ? `  dns-nameservers ${dns}\\n` : ''}" "$IF" "$IF" >> /etc/network/interfaces`,
        `  elif [ -d /etc/sysconfig/network-scripts ]; then`,
        `    printf "DEVICE=%s\\nNAME=%s\\nTYPE=Ethernet\\nONBOOT=yes\\nBOOTPROTO=none\\nIPADDR=${n.address}\\nPREFIX=${n.prefix}\\n${n.gateway ? `GATEWAY=${n.gateway}\\n` : ''}${(n.dns ?? []).map((d, i) => `DNS${i + 1}=${d}\\n`).join('')}" "$IF" "$IF" > "/etc/sysconfig/network-scripts/ifcfg-$IF"`,
        `  fi`,
        `fi`,
      )
    }
    L.push(
      'if [ $NP = 1 ]; then netplan apply; fi',
      'if [ $IFUP = 1 ]; then systemctl restart networking 2>/dev/null || /etc/init.d/networking restart; fi',
      'if [ $NM = 0 ] && [ $NP = 0 ] && [ $IFUP = 0 ] && [ -d /etc/sysconfig/network-scripts ]; then systemctl restart network 2>/dev/null; fi',
    )
  }
  L.push('rm -f "$0"', '')
  return L.join('\n')
}

/** Windows 첫 부팅 스크립트 (PowerShell) */
export function windowsIdentityPs1(id: GuestIdentity, macs: string[]): string {
  const ps = (s: string) => `'${s.replace(/'/g, "''")}'`
  const L: string[] = [
    '# MOAVI: 사이트 복구 테스트 VM — 새 IP·컴퓨터 이름 (첫 부팅 한 번)',
    'Start-Transcript -Path "C:\\Windows\\Temp\\moavi-dr-identity.log" -Append | Out-Null',
    'function Find-Nic($mac) { $until = (Get-Date).AddMinutes(5); do { $a = Get-NetAdapter -ErrorAction SilentlyContinue | Where-Object { $_.MacAddress -eq $mac }; if ($a) { return $a }; Start-Sleep -Seconds 5 } while ((Get-Date) -lt $until) }',
  ]
  for (const n of (id.nics ?? []).filter(x => macs[x.index])) {
    const mac = macs[n.index].toUpperCase().replace(/:/g, '-')
    L.push(
      `$a = Find-Nic ${ps(mac)}`,
      'if ($a) {',
      '  Set-NetIPInterface -InterfaceIndex $a.ifIndex -Dhcp Disabled -ErrorAction SilentlyContinue',
      '  Get-NetIPAddress -InterfaceIndex $a.ifIndex -AddressFamily IPv4 -ErrorAction SilentlyContinue | Remove-NetIPAddress -Confirm:$false -ErrorAction SilentlyContinue',
      '  Get-NetRoute -InterfaceIndex $a.ifIndex -DestinationPrefix 0.0.0.0/0 -ErrorAction SilentlyContinue | Remove-NetRoute -Confirm:$false -ErrorAction SilentlyContinue',
      `  New-NetIPAddress -InterfaceIndex $a.ifIndex -IPAddress ${ps(n.address)} -PrefixLength ${n.prefix}${n.gateway ? ` -DefaultGateway ${ps(n.gateway)}` : ''}`,
      ...(n.dns?.length ? [`  Set-DnsClientServerAddress -InterfaceIndex $a.ifIndex -ServerAddresses @(${n.dns.map(ps).join(', ')})`] : []),
      `} else { Write-Host 'MOAVI: no adapter with MAC ${mac}' }`,
    )
  }
  if (id.hostname) {
    L.push(
      `if ($env:COMPUTERNAME -ne ${ps(id.hostname.toUpperCase().slice(0, 15))}) {`,
      `  Rename-Computer -NewName ${ps(id.hostname)} -Force`,
      '  Stop-Transcript | Out-Null',
      '  Remove-Item -LiteralPath $MyInvocation.MyCommand.Path -Force -ErrorAction SilentlyContinue',
      '  Restart-Computer -Force',
      '}',
    )
  }
  L.push('Stop-Transcript | Out-Null', 'Remove-Item -LiteralPath $MyInvocation.MyCommand.Path -Force -ErrorAction SilentlyContinue', '')
  return L.join('\r\n')
}

const WIN_DIR = '/Program Files/Guestfs/Firstboot'
const WIN_PATH = `${WIN_DIR}/moavi-dr-identity.ps1`
const WIN_PATH_WIN = String.raw`C:\Program Files\Guestfs\Firstboot\moavi-dr-identity.ps1`

/**
 * 노드에서 돌릴 sh — 스크립트를 쓰고 virt-customize 로 첫 부팅에 걸어 둠 (디스크는 전부 -a: 루트가 다른 디스크의 LVM 일 수 있음)
 *  끝 줄에 virt-customize 의 종료 코드
 */
export function identityCommand(a: { devices: string[]; windows: boolean; script: string; workDir: string }): string {
  const b64 = Buffer.from(a.script).toString('base64')
  const local = `${a.workDir}/identity.${a.windows ? 'ps1' : 'sh'}`
  const disks = a.devices.map(d => `-a ${sq(d)}`).join(' ')
  const tail = a.windows
    ? ` --mkdir ${sq(WIN_DIR)} --upload ${sq(`${local}:${WIN_PATH}`)} --firstboot-command ${sq(`powershell.exe -NoProfile -ExecutionPolicy Bypass -File "${WIN_PATH_WIN}"`)}`
    : ` --firstboot ${sq(local)}`
  return [
    `mkdir -p ${sq(a.workDir)}`,
    `echo '${b64}' | base64 -d > ${sq(local)}`,
    `LIBGUESTFS_BACKEND=direct virt-customize --no-network --format raw ${disks}${tail} < /dev/null > ${sq(`${a.workDir}/identity.log`)} 2>&1; echo "rc=$?"`,
  ].join('\n')
}
