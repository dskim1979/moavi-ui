// MOAVI 관리 서버 이중화 — 화면에서 구성하는 작업 (install/ha/moavi-ha 의 agent 가 처리)
//  화면은 moavi_ha_jobs 에 작업을 남기기만 하고, 실제 구성은 서버(컨테이너 밖)의 root 가 함
//  여기 표 정의는 moavi-ha 의 ensure_job_tables 와 같아야 함 (먼저 부른 쪽이 만듦)
//  입력값은 여기서 한 번, 서버 도구에서 한 번 더 형식을 확인함 (서버 도구는 셸 명령에 끼워 넣지 않음)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/ha/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { createHash } from 'crypto'

export const JOB_DDL = [
  `CREATE TABLE IF NOT EXISTS moavi_ha_jobs (id bigserial PRIMARY KEY, at timestamptz NOT NULL DEFAULT now(), kind text NOT NULL, params jsonb NOT NULL DEFAULT '{}'::jsonb, requested_by text, state text NOT NULL DEFAULT 'pending', stage text, log text, code text, started_at timestamptz, done_at timestamptz, result text, vm jsonb, audited boolean NOT NULL DEFAULT false)`,
  `CREATE TABLE IF NOT EXISTS moavi_ha_enroll (id bigserial PRIMARY KEY, at timestamptz NOT NULL DEFAULT now(), job_id bigint, peer text NOT NULL, token_hash text NOT NULL, blob text NOT NULL, version text, expires_at timestamptz NOT NULL, used_at timestamptz, fails int NOT NULL DEFAULT 0, progress text, progress_at timestamptz, done boolean NOT NULL DEFAULT false)`,
  `CREATE TABLE IF NOT EXISTS moavi_ha_agent (node text PRIMARY KEY, version text, ssh_pubkey text, role text, seen_at timestamptz NOT NULL DEFAULT now())`,
]

export type JobKind = 'setup' | 'reissue' | 'join' | 'uninstall' | 'provision'

/** 화면이 넣는 작업 — 서버 도구가 처리하는 종류 */
export const JOB_KINDS: readonly JobKind[] = ['setup', 'reissue', 'join', 'uninstall', 'provision']

export function isIpv4(s: unknown): s is string {
  if (typeof s !== 'string') return false
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(s)
  return !!m && m.slice(1).every(o => /^(0|[1-9]\d{0,2})$/.test(o) && Number(o) <= 255)
}

export function isCidr(s: unknown): s is string {
  if (typeof s !== 'string') return false
  const m = /^([^/]+)\/(\d{1,2})$/.exec(s)
  return !!m && isIpv4(m[1]) && Number(m[2]) >= 8 && Number(m[2]) <= 32
}

export function ipToInt(ip: string): number {
  return ip.split('.').reduce((a, o) => a * 256 + Number(o), 0)
}

/** 두 IP 가 prefix 길이 안에서 같은 망인지 */
export function sameSubnet(a: string, b: string, prefix: number): boolean {
  const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0
  return ((ipToInt(a) & mask) >>> 0) === ((ipToInt(b) & mask) >>> 0)
}

export const ENROLL_CODE_RE = /^MHA1\.[A-Za-z0-9_-]{60,400}$/
export const isEnrollCode = (s: unknown): s is string => typeof s === 'string' && ENROLL_CODE_RE.test(s.trim())

/** 대기 서버가 보내는 토큰(sha256('moavi-ha-auth:'+비밀값) 16진)을 저장된 값(그 sha256)과 비교하는 형태로 */
export const tokenHash = (token: string) => createHash('sha256').update(token).digest('hex')
export const isToken = (s: unknown): s is string => typeof s === 'string' && /^[0-9a-f]{64}$/.test(s)

type SetupInput = { vip?: unknown; peer?: unknown; witness?: unknown; iface?: unknown }

/** 주 서버 구성 입력 확인 — 오류 문구(한국어) 또는 정리한 값 */
export function checkSetup(b: SetupInput, localIps: string[] = []): { error: string } | { vip: string; peer: string; witness?: string; iface?: string } {
  const vip = typeof b.vip === 'string' ? b.vip.trim() : ''
  const peer = typeof b.peer === 'string' ? b.peer.trim() : ''
  const witness = typeof b.witness === 'string' ? b.witness.trim() : ''
  const iface = typeof b.iface === 'string' ? b.iface.trim() : ''
  if (!isCidr(vip)) return { error: '가상 IP 는 192.168.0.150/24 처럼 접두사 길이까지 적어 주세요' }
  if (!isIpv4(peer)) return { error: '대기 서버 IP 가 IPv4 주소가 아닙니다' }
  const [vipIp, pfx] = vip.split('/')
  if (vipIp === peer || localIps.includes(vipIp)) return { error: '가상 IP 는 두 서버가 쓰지 않는 빈 IP 여야 합니다' }
  if (localIps.includes(peer)) return { error: '대기 서버 IP 가 이 서버 IP 와 같습니다' }
  if (!sameSubnet(vipIp, peer, Number(pfx))) return { error: '가상 IP 와 대기 서버는 같은 네트워크여야 합니다' }
  if (witness && !isIpv4(witness)) return { error: '증인은 IPv4 주소여야 합니다 (비우면 기본 게이트웨이)' }
  if (iface && !/^[A-Za-z0-9._-]{1,15}$/.test(iface)) return { error: '네트워크 인터페이스 이름 형식이 아닙니다' }
  return { vip, peer, ...(witness ? { witness } : {}), ...(iface ? { iface } : {}) }
}

export type ProvisionInput = {
  connectionId: string; node: string; storage: string; bridge: string; vlan?: number
  vmIp: string; gateway: string; dns?: string; cores: number; memoryMb: number; diskGb: number
  vip: string; witness?: string; imageVolid?: string; name: string
}

const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9.-]{0,62}$/
const ID_RE = /^[A-Za-z0-9._-]{1,64}$/

/** 3단계(대기 서버 VM 만들기) 입력 확인 */
export function checkProvision(b: any): { error: string } | ProvisionInput {
  const s = (v: unknown) => (typeof v === 'string' ? v.trim() : '')
  const n = (v: unknown) => (typeof v === 'number' ? v : typeof v === 'string' && /^\d+$/.test(v) ? Number(v) : NaN)
  const connectionId = s(b?.connectionId), node = s(b?.node), storage = s(b?.storage), bridge = s(b?.bridge)
  const vmIp = s(b?.vmIp), gateway = s(b?.gateway), dns = s(b?.dns), vip = s(b?.vip), witness = s(b?.witness), imageVolid = s(b?.imageVolid)
  const name = s(b?.name) || 'moavi-standby'
  const vlan = b?.vlan === undefined || b?.vlan === '' || b?.vlan === null ? undefined : n(b.vlan)
  const cores = n(b?.cores ?? 4), memoryMb = n(b?.memoryMb ?? 8192), diskGb = n(b?.diskGb ?? 80)
  if (!ID_RE.test(connectionId) || !ID_RE.test(node) || !ID_RE.test(storage) || !ID_RE.test(bridge)) return { error: 'Proxmox 연결·노드·저장소·브리지를 고르세요' }
  if (vlan !== undefined && !(Number.isInteger(vlan) && vlan >= 1 && vlan <= 4094)) return { error: 'VLAN 은 1~4094' }
  if (!isCidr(vmIp)) return { error: '새 VM 의 IP 는 192.168.0.152/24 처럼 접두사 길이까지 적어 주세요' }
  if (!isIpv4(gateway)) return { error: '게이트웨이가 IPv4 주소가 아닙니다' }
  if (dns && !dns.split(/[ ,]+/).every(isIpv4)) return { error: 'DNS 는 IPv4 주소 (여러 개면 쉼표)' }
  if (!(Number.isInteger(cores) && cores >= 2 && cores <= 64)) return { error: 'vCPU 는 2~64' }
  if (!(Number.isInteger(memoryMb) && memoryMb >= 4096 && memoryMb <= 262144)) return { error: '메모리는 4096~262144 MB' }
  if (!(Number.isInteger(diskGb) && diskGb >= 40 && diskGb <= 4096)) return { error: '디스크는 40~4096 GB' }
  if (imageVolid && !/^[A-Za-z0-9._-]+:[A-Za-z0-9._/-]+$/.test(imageVolid)) return { error: '이미지 볼륨 형식이 아닙니다 (저장소:import/파일)' }
  if (!NAME_RE.test(name)) return { error: 'VM 이름은 영문·숫자·점·하이픈' }
  const [ip, pfx] = vmIp.split('/')
  if (!sameSubnet(ip, gateway, Number(pfx))) return { error: '게이트웨이가 VM IP 와 같은 네트워크가 아닙니다' }
  const setup = checkSetup({ vip, peer: ip, witness })
  if ('error' in setup) return setup
  return {
    connectionId, node, storage, bridge, ...(vlan !== undefined ? { vlan } : {}),
    vmIp, gateway, ...(dns ? { dns: dns.split(/[ ,]+/).join(' ') } : {}),
    cores, memoryMb, diskGb, vip, ...(setup.witness ? { witness: setup.witness } : {}), ...(imageVolid ? { imageVolid } : {}), name,
  }
}
