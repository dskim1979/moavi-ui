// MOAVI 다른 하이퍼바이저 통합 — Hyper-V 제공자 (WinRM 으로 PowerShell 한 번 돌려 현황 읽기 · VM 작업)
//  현황은 PowerShell 한 번 (WinRM 호출마다 powershell.exe 시작 + Hyper-V 모듈 읽기로 몇 초씩 들어서). 디스크 크기는 파일 크기(Get-Item) — Get-VHD 는 느림
//  VM 은 GUID(VMId) 로만 가리킴. 이름은 작은따옴표 문자열로 이스케이프해 넘김
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/hv/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { decryptSecret } from '@/lib/crypto/secret'
import { WinRMClient, type WinRMConnection } from '@/lib/hyperv/winrm'
import type { VmwAlarm, VmwDatastore, VmwHost, VmwMonitor, VmwVm } from '../vmware/monitor'
import { VmwareActionError, type ActionInput, type VmSnapshot } from '../vmware/actions'
import { credsOf, type HvConnRow, type HvProvider } from './types'
import { gzipSync } from 'zlib'

const GUID = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/

/** 연결 → WinRM 접속 정보 (api/v1/hyperv/[id]/vms 와 같은 규칙, 기본 아이디 Administrator) */
export function winrmOf(conn: HvConnRow): WinRMConnection {
  const { user, password } = credsOf(conn.apiTokenEnc, decryptSecret, 'Administrator')
  let host = conn.baseUrl.replace(/^https?:\/\//, '')
  while (host.endsWith('/')) host = host.slice(0, -1)
  host = host.split(':')[0]
  const useSSL = conn.baseUrl.startsWith('https') // 국가용 ③ — 검증 설정이 HTTP 평문으로 내려가지 않게
  return { host, username: user, password, useSSL }
}

/** PowerShell 작은따옴표 문자열 — 따옴표는 두 번 (‘ ’ ‚ ‛ 도 따옴표로 읽힘), 줄바꿈·제어 문자는 뺌 */
export function psQuote(s: string) {
  return `'${s.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/['‘’‚‛]/g, '$&$&')}'`
}

/** 출력에서 JSON 만 (앞뒤에 다른 줄이 붙어도) */
export function parseJson(raw: string): any {
  const t = raw.trim()
  try { return JSON.parse(t) } catch {}
  const a = t.indexOf('{'), b = t.lastIndexOf('}')
  if (a >= 0 && b > a) return JSON.parse(t.slice(a, b + 1))
  throw new Error(`Hyper-V: unexpected PowerShell output: ${t.slice(0, 300)}`)
}

/** ConvertTo-Json 은 하나면 개체, 여럿이면 배열, 없으면 null */
const arr = (v: unknown): any[] => (Array.isArray(v) ? v : v == null || v === '' ? [] : [v])
const num = (v: unknown) => {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}
const str = (v: unknown) => (v == null ? '' : String(v))

// ---------------------------------------------------------------------------
// 현황
// ---------------------------------------------------------------------------

/** 현황 스크립트 — 조각마다 실패해도 나머지는 나오게 */
/**
 * 긴 스크립트 보내기 — WinRM 은 스크립트를 -EncodedCommand(UTF-16 base64, 원문의 약 2.7배)로 명령줄에 실어 보내는데
 *  Windows 명령줄은 8191 자까지라 긴 스크립트는 'The command line is too long' 으로 실패함
 *  → 길면 줄 앞뒤 공백·주석을 걷고 gzip 으로 줄여, 호스트에서 풀어 실행하는 짧은 스크립트로 바꿈 (PowerShell 5.1 에서도 됨)
 */
export const PS_ENCODED_LIMIT = 7000
export function packPs(script: string): string {
  const encodedLen = (s: string) => Math.ceil((s.length * 2) / 3) * 4
  if (encodedLen(script) <= PS_ENCODED_LIMIT) return script
  const mini = script.split('\n').map(l => l.trim()).filter(l => l && !l.startsWith('#')).join('\n')
  const b64 = gzipSync(Buffer.from(mini, 'utf8')).toString('base64')
  return `iex (New-Object IO.StreamReader(New-Object IO.Compression.GZipStream((New-Object IO.MemoryStream(,[Convert]::FromBase64String('${b64}'))),[IO.Compression.CompressionMode]::Decompress))).ReadToEnd()`
}

export const MONITOR_PS = String.raw`
$ErrorActionPreference = 'SilentlyContinue'
$cs = Get-CimInstance Win32_ComputerSystem
$os = Get-CimInstance Win32_OperatingSystem
$load = (Get-CimInstance Win32_Processor | Measure-Object -Property LoadPercentage -Average).Average
$vmh = Get-VMHost
$me = if ($vmh.Name) { [string]$vmh.Name } else { [string]$env:COMPUTERNAME }
$up = 0; if ($os.LastBootUpTime) { $up = [int64]((Get-Date) - $os.LastBootUpTime).TotalSeconds }
$vmms = [string](Get-Service vmms).Status
$cluster = $null; $nodes = @(); $csv = @()
try {
  $c = Get-Cluster -ErrorAction Stop
  $cluster = [string]$c.Name
  $nodes = @(Get-ClusterNode -ErrorAction Stop | ForEach-Object { @{ Name = [string]$_.Name; State = [string]$_.State } })
  $csv = @(Get-ClusterSharedVolume -ErrorAction Stop | ForEach-Object {
    $i = $_.SharedVolumeInfo | Select-Object -First 1
    @{ Id = [string]$_.Id; Name = [string]$_.Name; Path = [string]$i.FriendlyVolumeName; Size = [int64]$i.Partition.Size; Free = [int64]$i.Partition.FreeSpace; State = [string]$_.State }
  })
} catch {}
$vols = @(Get-Volume | Where-Object { [string]$_.DriveType -eq 'Fixed' -and $_.Size -gt 0 -and $_.DriveLetter } | ForEach-Object {
  @{ Letter = [string]$_.DriveLetter; Label = [string]$_.FileSystemLabel; FS = [string]$_.FileSystem; Size = [int64]$_.Size; Free = [int64]$_.SizeRemaining; Health = [string]$_.HealthStatus }
})
$guestOs = @{}
foreach ($k in Get-CimInstance -Namespace root\virtualization\v2 -ClassName Msvm_KvpExchangeComponent) {
  foreach ($x in $k.GuestIntrinsicExchangeItems) {
    try {
      $d = [xml]$x
      $p = $d.INSTANCE.PROPERTY
      if (($p | Where-Object { $_.NAME -eq 'Name' }).VALUE -eq 'OSName') { $guestOs[[string]$k.SystemName] = [string]($p | Where-Object { $_.NAME -eq 'Data' }).VALUE }
    } catch {}
  }
}
$vms = @(foreach ($vm in Get-VM) {
  $id = $vm.VMId.ToString()
  $disks = @(foreach ($hd in $vm.HardDrives) {
    $size = 0
    if ($hd.Path) { try { $size = [int64](Get-Item -LiteralPath $hd.Path -ErrorAction Stop).Length } catch {} }
    @{ Path = [string]$hd.Path; Size = $size }
  })
  $ips = @(foreach ($n in $vm.NetworkAdapters) { foreach ($a in $n.IPAddresses) { [string]$a } })
  @{
    Id = $id; Name = [string]$vm.Name; Host = [string]$vm.ComputerName; State = [string]$vm.State
    CPUUsage = [int]$vm.CPUUsage; Cpus = [int]$vm.ProcessorCount
    MemAssigned = [int64]$vm.MemoryAssigned; MemDemand = [int64]$vm.MemoryDemand; MemStartup = [int64]$vm.MemoryStartup
    Uptime = [int64]$vm.Uptime.TotalSeconds; Generation = [int]$vm.Generation; Heartbeat = [string]$vm.Heartbeat
    GuestOs = [string]$guestOs[$id]; Ips = $ips; Nics = @($vm.NetworkAdapters).Count; Disks = $disks
  }
})
$events = @()
try {
  $events = @(Get-WinEvent -FilterHashtable @{ LogName = @('Microsoft-Windows-Hyper-V-VMMS-Admin', 'Microsoft-Windows-Hyper-V-Worker-Admin'); Level = @(1, 2, 3); StartTime = (Get-Date).AddHours(-24) } -MaxEvents 100 -ErrorAction Stop |
    Sort-Object TimeCreated -Descending | Select-Object -First 20 | ForEach-Object {
      $m = [string]$_.Message; if ($m.Length -gt 500) { $m = $m.Substring(0, 500) }
      @{ Log = [string]$_.LogName; Record = [int64]$_.RecordId; Id = [int]$_.Id; Level = [int]$_.Level; Time = $_.TimeCreated.ToUniversalTime().ToString('o'); Message = $m }
    })
} catch {}
@{
  Host = @{
    Name = $me; Manufacturer = [string]$cs.Manufacturer; Model = [string]$cs.Model
    Logical = [int]$(if ($vmh.LogicalProcessorCount) { $vmh.LogicalProcessorCount } else { $cs.NumberOfLogicalProcessors })
    MemTotal = [int64]$os.TotalVisibleMemorySize * 1024; MemFree = [int64]$os.FreePhysicalMemory * 1024
    Load = [double]$load; Uptime = $up; Caption = [string]$os.Caption; Version = [string]$os.Version; Vmms = $vmms
  }
  Cluster = $cluster; Nodes = $nodes; Csv = $csv; Volumes = $vols; VMs = $vms; Events = $events
} | ConvertTo-Json -Depth 6 -Compress
`.trim()

/** Heartbeat(OkApplicationsHealthy · NoContact · LostCommunication …) → 게스트 도구 상태 */
function toolsOf(heartbeat: string, power: string): string {
  if (/^Ok/i.test(heartbeat)) return 'guestToolsRunning'
  if (heartbeat || power === 'poweredOn') return 'guestToolsNotRunning'
  return ''
}

const POWER: Record<string, string> = { Running: 'poweredOn', Off: 'poweredOff', Saved: 'suspended', Paused: 'suspended' }

/** 디스크 경로 → 가장 길게 맞는 볼륨 */
function volumeOf(path: string, roots: Array<{ mor: string; root: string }>): string | null {
  const p = path.toLowerCase()
  let best: { mor: string; root: string } | null = null
  for (const r of roots) if (r.root && p.startsWith(r.root) && (!best || r.root.length > best.root.length)) best = r
  return best?.mor ?? null
}

/** 스크립트 출력(JSON) → VmwMonitor */
export function toMonitor(data: any, now = new Date()): VmwMonitor {
  const h = data?.Host ?? {}
  const me = str(h.Name) || 'hyperv'
  const cluster = str(data?.Cluster) || null
  const logical = Math.max(1, num(h.Logical))
  const total = logical * 1000
  const memTotal = num(h.MemTotal)
  const vmms = str(h.Vmms)
  const self: VmwHost = {
    mor: me, name: me, cluster,
    connection: 'connected', power: 'poweredOn', maintenance: false,
    status: vmms === 'Running' ? 'ok' : vmms ? 'crit' : 'unknown',
    cpuUsedMhz: Math.round((num(h.Load) / 100) * total), cpuTotalMhz: total, cores: logical,
    memUsedBytes: Math.max(0, memTotal - num(h.MemFree)), memTotalBytes: memTotal,
    uptimeS: num(h.Uptime), vendor: str(h.Manufacturer), model: str(h.Model),
    product: [str(h.Caption), str(h.Version)].filter(Boolean).join(' '),
  }
  const hosts: VmwHost[] = [self]
  // 클러스터의 다른 노드 — 상태만 (사용량은 그 노드에 따로 물어야 해서 0)
  for (const n of arr(data?.Nodes)) {
    const name = str(n?.Name)
    if (!name) continue
    const state = str(n?.State)
    if (name.toLowerCase() === me.toLowerCase()) { if (state === 'Paused') self.maintenance = true; continue }
    hosts.push({
      mor: name, name, cluster,
      connection: state === 'Up' || state === 'Paused' ? 'connected' : 'notResponding',
      power: state === 'Down' ? 'unknown' : 'poweredOn', maintenance: state === 'Paused', status: state === 'Down' ? 'crit' : 'unknown',
      cpuUsedMhz: 0, cpuTotalMhz: 0, cores: 0, memUsedBytes: 0, memTotalBytes: 0, uptimeS: 0, vendor: '', model: '', product: '',
    })
  }
  const allHosts = hosts.map(x => x.mor)

  const datastores: VmwDatastore[] = []
  const roots: Array<{ mor: string; root: string }> = []
  for (const v of arr(data?.Volumes)) {
    const letter = str(v?.Letter).slice(0, 1).toUpperCase()
    if (!letter) continue
    const mor = `vol-${letter}`
    const label = str(v?.Label)
    datastores.push({ mor, name: label ? `${label} (${letter}:)` : `${letter}:`, type: str(v?.FS), capacity: num(v?.Size), free: num(v?.Free), accessible: str(v?.Health) !== 'Unhealthy', hosts: [me] })
    roots.push({ mor, root: `${letter}:\\`.toLowerCase() })
  }
  for (const v of arr(data?.Csv)) {
    const id = str(v?.Id) || str(v?.Name)
    if (!id) continue
    const mor = `csv-${id}`
    datastores.push({ mor, name: str(v?.Name) || id, type: 'CSVFS', capacity: num(v?.Size), free: num(v?.Free), accessible: str(v?.State) === 'Online', hosts: allHosts })
    const p = str(v?.Path).toLowerCase()
    if (p) roots.push({ mor, root: p.endsWith('\\') ? p : `${p}\\` })
  }

  const vms: VmwVm[] = arr(data?.VMs).filter(v => str(v?.Id)).map(v => {
    const power = POWER[str(v.State)] ?? 'unknown'
    const disks = arr(v.Disks)
    const committed = disks.reduce((s, d) => s + num(d?.Size), 0)
    const ips = arr(v.Ips).map(str)
    const ip = ips.find(a => /^\d+\.\d+\.\d+\.\d+$/.test(a) && !a.startsWith('169.254.')) ?? ips.find(a => /^\d+\.\d+\.\d+\.\d+$/.test(a)) ?? ''
    const vcpu = num(v.Cpus)
    const assigned = num(v.MemAssigned) / 1048576, demand = num(v.MemDemand) / 1048576
    return {
      mor: str(v.Id), name: str(v.Name) || str(v.Id), host: str(v.Host) || me, power,
      // CPUUsage 는 호스트 전체에 대한 % — 호스트 '용량'(논리 CPU × 1000) 비율로 바꿈
      cpuUsedMhz: Math.round((num(v.CPUUsage) / 100) * total), cpuMaxMhz: Math.round((total * vcpu) / logical),
      memUsedMb: Math.round(demand > 0 ? demand : assigned), memMb: Math.round(Math.max(num(v.MemStartup) / 1048576, assigned)),
      vcpu, uptimeS: num(v.Uptime), guestOs: str(v.GuestOs), ip,
      tools: toolsOf(str(v.Heartbeat), power),
      // 크기를 모르는 할당 크기는 실제 파일 크기와 같게
      committed, provisioned: committed,
      disks: disks.length, nics: num(v.Nics),
      datastores: [...new Set(disks.map(d => volumeOf(str(d?.Path), roots)).filter((m): m is string => !!m))],
    }
  })

  const alarms: VmwAlarm[] = arr(data?.Events).map(e => {
    const msg = str(e?.Message)
    const low = msg.toLowerCase()
    // 메시지에 VM GUID 나 따옴표 친 VM 이름이 있으면 그 VM, 없으면 호스트
    const vm = vms.find(x => low.includes(x.mor.toLowerCase())) ??
      vms.find(x => msg.includes(`'${x.name}'`) || msg.includes(`"${x.name}"`)) ??
      vms.find(x => x.name.length >= 3 && msg.includes(x.name))
    const level = num(e?.Level)
    return {
      key: `${str(e?.Log)}:${str(e?.Record)}`,
      entityType: vm ? 'VirtualMachine' : 'HostSystem',
      entity: vm ? vm.mor : me, entityName: vm ? vm.name : me,
      alarm: `event-${str(e?.Id)}`,
      name: (msg.split(/\r?\n/)[0] || `Event ${str(e?.Id)}`).slice(0, 200),
      status: level >= 1 && level <= 2 ? 'red' : 'yellow',
      time: str(e?.Time), acknowledged: false,
    }
  })

  return { isVcenter: !!cluster, version: str(h.Version), hosts, vms, datastores, alarms, fetchedAt: now.toISOString() }
}

// ---------------------------------------------------------------------------
// 작업
// ---------------------------------------------------------------------------

/** 작업 스크립트 틀 — 실패도 JSON 으로 (WinRM 은 stdout 이 있으면 stderr 를 보지 않음) */
function wrap(body: string) {
  return `$ErrorActionPreference = 'Stop'
try {
${body}
} catch { @{ ok = $false; err = [string]$_.Exception.Message; id = [string]$_.FullyQualifiedErrorId; cat = [string]$_.CategoryInfo.Category } | ConvertTo-Json -Compress }`
}

/** PowerShell 오류 → 알아듣는 말 */
export function psError(r: { err?: string; id?: string; cat?: string }, en: boolean): VmwareActionError {
  const err = str(r.err), all = `${err} ${str(r.id)} ${str(r.cat)}`
  if (/MOAVI_NOIC/.test(all)) return new VmwareActionError(en ? 'Hyper-V integration services (shutdown) are not running in the guest — use power off instead.' : '게스트에 Hyper-V 통합 서비스(종료)가 돌고 있지 않습니다 — 강제 끄기를 쓰세요.', 'state')
  if (/MOAVI_NOSNAP/.test(all)) return new VmwareActionError(en ? 'The checkpoint no longer exists.' : '체크포인트가 이미 없습니다.', 'input')
  if (/MOAVI_STATE|InvalidState|InvalidOperation|current state|not in a valid state|cannot be performed while/i.test(all)) return new VmwareActionError(en ? 'The VM is not in a state that allows this.' : '지금 VM 상태에서는 할 수 없는 작업입니다.', 'state')
  if (/PermissionDenied|UnauthorizedAccess|access (is )?denied|not have the required permission/i.test(all)) return new VmwareActionError(en ? 'The Windows account of this connection has no permission for this (it must be in Hyper-V Administrators).' : '이 연결에 등록된 Windows 계정에 이 작업 권한이 없습니다 (Hyper-V Administrators 그룹이어야 함).', 'fault')
  if (/ObjectNotFound|unable to find a virtual machine/i.test(all)) return new VmwareActionError(en ? 'The VM was not found on the Hyper-V host.' : 'Hyper-V 호스트에서 VM 을 찾지 못했습니다.', 'input')
  return new VmwareActionError(err || 'Hyper-V error', 'fault')
}

async function run(conn: HvConnRow, body: string, en: boolean): Promise<any> {
  let raw: string
  try {
    raw = await new WinRMClient(winrmOf(conn)).execute(packPs(wrap(body)))
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    if ((e as Error)?.name === 'AbortError' || /timed? ?out|abort/i.test(msg)) throw new VmwareActionError(en ? 'The Hyper-V host did not answer in time — the task may still be running there.' : 'Hyper-V 호스트가 제때 답하지 않았습니다 — 호스트에서 작업이 아직 진행 중일 수 있습니다.', 'timeout')
    if (/PowerShell error/.test(msg)) throw psError({ err: msg.replace(/^PowerShell error:\s*/, '') }, en)
    throw new VmwareActionError(msg, 'fault')
  }
  const r = parseJson(raw)
  if (r?.ok === false) throw psError(r, en)
  return r
}

const OK = `@{ ok = $true } | ConvertTo-Json -Compress`

/** 작업 하나의 PowerShell 본문 (VM 은 GUID 로) */
export function actionScript(vmId: string, input: ActionInput, en: boolean): { ps: string; result: 'done' | 'running' } {
  if (!GUID.test(vmId)) throw new VmwareActionError('bad vm id', 'input')
  const vm = `$vm = Get-VM -Id '${vmId}'`
  // 게스트 종료 구성 요소 (통합 서비스) — 없거나 꺼졌거나 응답 없으면 MOAVI_NOIC
  const sc = `if ([string]$vm.State -ne 'Running') { throw 'MOAVI_STATE' }
$sc = Get-CimInstance -Namespace root\\virtualization\\v2 -ClassName Msvm_ShutdownComponent -Filter "SystemName='${vmId}'" -ErrorAction SilentlyContinue | Select-Object -First 1
if (-not $sc -or $sc.EnabledState -eq 3 -or (@(12, 13) -contains $sc.OperationalStatus[0])) { throw 'MOAVI_NOIC' }`
  const snapshot = () => {
    if (!input.snapshot || !GUID.test(input.snapshot)) throw new VmwareActionError('bad snapshot id', 'input')
    return `$snap = Get-VMSnapshot -VM $vm | Where-Object { $_.Id -eq [guid]'${input.snapshot}' } | Select-Object -First 1
if (-not $snap) { throw 'MOAVI_NOSNAP' }`
  }
  switch (input.action) {
    case 'powerOn': return { ps: `${vm}\nStart-VM -VM $vm -Confirm:$false\n${OK}`, result: 'done' }
    case 'powerOff': return { ps: `${vm}\nStop-VM -VM $vm -TurnOff -Force -Confirm:$false\n${OK}`, result: 'done' }
    case 'reset': return { ps: `${vm}\nRestart-VM -VM $vm -Force -Confirm:$false\n${OK}`, result: 'done' }
    case 'suspend': return { ps: `${vm}\nSave-VM -VM $vm -Confirm:$false\n${OK}`, result: 'done' }
    // 게스트 종료·재시작은 요청만 하고 바로 돌아옴 (Stop-VM 은 끝날 때까지 붙잡혀 WinRM 시간을 넘길 수 있음)
    case 'shutdownGuest': return {
      ps: `${vm}\n${sc}
$r = Invoke-CimMethod -InputObject $sc -MethodName InitiateShutdown -Arguments @{ Force = $true; Reason = 'MOAVI' }
if ($r.ReturnValue -ne 0 -and $r.ReturnValue -ne 4096) { throw "InitiateShutdown failed ($($r.ReturnValue))" }
${OK}`, result: 'running',
    }
    // 재시작: InitiateReboot (2016 부터). 없으면 정상 종료 후 켜기
    case 'rebootGuest': return {
      ps: `${vm}\n${sc}
if (@($sc.CimClass.CimClassMethods | ForEach-Object { $_.Name }) -contains 'InitiateReboot') {
  $r = Invoke-CimMethod -InputObject $sc -MethodName InitiateReboot -Arguments @{ Force = $true; Reason = 'MOAVI' }
  if ($r.ReturnValue -ne 0 -and $r.ReturnValue -ne 4096) { throw "InitiateReboot failed ($($r.ReturnValue))" }
} else {
  Stop-VM -VM $vm -Force -Confirm:$false
  Start-VM -VM $vm -Confirm:$false
}
${OK}`, result: 'running',
    }
    case 'snapshot': {
      const name = (input.name ?? '').trim().slice(0, 80)
      if (!name) throw new VmwareActionError(en ? 'Enter a snapshot name.' : '스냅샷 이름을 넣으세요.', 'input')
      return { ps: `${vm}\nCheckpoint-VM -VM $vm -SnapshotName ${psQuote(name)} -Confirm:$false\n${OK}`, result: 'done' }
    }
    case 'revertSnapshot': return { ps: `${vm}\n${snapshot()}\nRestore-VMSnapshot -VMSnapshot $snap -Confirm:$false\n${OK}`, result: 'done' }
    case 'removeSnapshot': return { ps: `${vm}\n${snapshot()}\nRemove-VMSnapshot -VMSnapshot $snap -Confirm:$false\n${OK}`, result: 'done' }
    case 'clone':
      throw new VmwareActionError(en ? 'Hyper-V has no direct clone — export the VM and import it as a copy in Hyper-V Manager.' : 'Hyper-V 에는 바로 복제하는 기능이 없습니다 — Hyper-V 관리자에서 내보내기 후 복사본으로 가져오기를 하세요.', 'restricted')
  }
  throw new VmwareActionError('unknown action', 'input')
}

/** 체크포인트 목록 → 트리 순서로 펼침 (깊이 = 부모 사슬 길이) */
export function toSnapshots(data: any): VmSnapshot[] {
  const list = arr(data?.Snapshots).map(s => ({ id: str(s?.Id).toLowerCase(), name: str(s?.Name), notes: str(s?.Notes), created: str(s?.Created), parent: str(s?.Parent).toLowerCase() }))
  const current = str(data?.Current).toLowerCase()
  const ids = new Set(list.map(s => s.id))
  const byCreated = (a: { created: string }, b: { created: string }) => a.created.localeCompare(b.created)
  const out: VmSnapshot[] = []
  const walk = (parent: string, depth: number) => {
    for (const s of list.filter(x => (parent ? x.parent === parent : !x.parent || !ids.has(x.parent))).sort(byCreated)) {
      if (out.some(o => o.mor === s.id)) continue
      out.push({ mor: s.id, name: s.name, description: s.notes, created: s.created, current: s.id === current, depth })
      walk(s.id, depth + 1)
    }
  }
  walk('', 0)
  return out
}

export const hypervProvider: HvProvider = {
  kind: 'hyperv',
  label: 'Hyper-V',
  capabilities: { clone: false, suspend: true, guestOps: true, replica: false },
  async monitor(conn) {
    const raw = await new WinRMClient(winrmOf(conn)).execute(packPs(MONITOR_PS))
    return toMonitor(parseJson(raw))
  },
  async snapshots(conn, vmId) {
    if (!GUID.test(vmId)) throw new VmwareActionError('bad vm id', 'input')
    const data = await run(conn, `$vm = Get-VM -Id '${vmId}'
$s = @(Get-VMSnapshot -VM $vm | ForEach-Object { @{ Id = [string]$_.Id; Name = [string]$_.Name; Notes = [string]$_.Notes; Created = $_.CreationTime.ToUniversalTime().ToString('o'); Parent = [string]$_.ParentSnapshotId } })
@{ ok = $true; Current = [string]$vm.ParentSnapshotId; Snapshots = $s } | ConvertTo-Json -Depth 4 -Compress`, false)
    return toSnapshots(data)
  },
  async action(conn, vmId, input, en) {
    const { ps, result } = actionScript(vmId, input, en)
    await run(conn, ps, en)
    return result
  },
}
