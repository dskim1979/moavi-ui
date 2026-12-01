// MOAVI 하드웨어(BMC) 등록 정보 — settings 테이블(JSONB)의 'moavi_bmc' 한 행 (provider 테넌트)
//  비밀번호는 encryptSecret(연결 토큰과 같은 방식)으로 암호화해 저장하고 화면·API 로 내보내지 않음
//  ※ KCMVP 적용 시 연결 토큰 암호화와 함께 검증 모듈로 교체 대상 (docs/security-certification-kcmvp.md)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/bmc/ 로 복사합니다. 수정은 moavi/overlay 에서.

import crypto from "crypto"

import { getSetting, setSetting } from "@/lib/db/settings"
import { decryptSecret, encryptSecret } from "@/lib/crypto/secret"

import { normalizeHost, type BmcTarget } from "./redfish"
import { bi } from "@/lib/moavi/i18n"

export const BMC_SETTING_KEY = "moavi_bmc"
export const BMC_TENANT = "default"
const MAX_SERVERS = 500

export type BmcServer = {
  id: string
  name: string
  host: string
  username: string
  passwordEnc: string
  insecureTLS: boolean
  connId?: string | null
  node?: string | null
}

/** 화면·API 로 내보내는 모양 (비밀번호 제외) */
export type BmcServerPublic = Omit<BmcServer, "passwordEnc"> & { hasPassword: boolean }

export async function listServers(): Promise<BmcServer[]> {
  const v = await getSetting<{ servers?: BmcServer[] }>(BMC_SETTING_KEY, BMC_TENANT)
  return Array.isArray(v?.servers) ? v!.servers! : []
}

async function save(servers: BmcServer[]) {
  await setSetting(BMC_SETTING_KEY, BMC_TENANT, { servers })
}

export function toPublic(s: BmcServer): BmcServerPublic {
  const { passwordEnc, ...rest } = s
  return { ...rest, hasPassword: !!passwordEnc }
}

export function toTarget(s: BmcServer): BmcTarget {
  return { host: s.host, username: s.username, password: decryptSecret(s.passwordEnc), insecureTLS: s.insecureTLS }
}

type Input = { name?: string; host?: string; username?: string; password?: string; insecureTLS?: boolean; connId?: string | null; node?: string | null }

function clean(input: Input, prev?: BmcServer): Omit<BmcServer, "id"> {
  const name = String(input.name ?? prev?.name ?? "").trim().slice(0, 80)
  const host = normalizeHost(String(input.host ?? prev?.host ?? ""))
  const username = String(input.username ?? prev?.username ?? "").trim().slice(0, 100)
  if (!name) throw bi("이름을 입력하세요", "Enter a name")
  if (!username) throw bi("BMC 계정을 입력하세요", "Enter the BMC account")
  const password = typeof input.password === "string" && input.password !== "" ? input.password : null
  if (!password && !prev?.passwordEnc) throw bi("BMC 비밀번호를 입력하세요", "Enter the BMC password")
  return {
    name,
    host,
    username,
    passwordEnc: password ? encryptSecret(password) : prev!.passwordEnc,
    insecureTLS: input.insecureTLS ?? prev?.insecureTLS ?? true,
    connId: (input.connId ?? prev?.connId ?? null) || null,
    node: (input.node ?? prev?.node ?? null) || null,
  }
}

export async function addServer(input: Input): Promise<BmcServer> {
  const servers = await listServers()
  if (servers.length >= MAX_SERVERS) throw bi(`최대 ${MAX_SERVERS}대까지 등록할 수 있습니다`, `Up to ${MAX_SERVERS} BMCs can be registered`)
  const s: BmcServer = { id: crypto.randomUUID(), ...clean(input) }
  if (servers.some(x => x.host === s.host)) throw bi("이미 등록된 BMC 주소입니다", "This BMC address is already registered")
  await save([...servers, s])
  return s
}

export async function updateServer(id: string, input: Input): Promise<BmcServer> {
  const servers = await listServers()
  const i = servers.findIndex(x => x.id === id)
  if (i < 0) throw bi("등록 정보를 찾지 못했습니다", "Registration not found")
  const s: BmcServer = { id, ...clean(input, servers[i]) }
  if (servers.some(x => x.id !== id && x.host === s.host)) throw bi("이미 등록된 BMC 주소입니다", "This BMC address is already registered")
  servers[i] = s
  await save(servers)
  return s
}

export async function removeServer(id: string) {
  const servers = await listServers()
  await save(servers.filter(x => x.id !== id))
}

/** 저장 전 연결 시험용: 입력값(비밀번호 없으면 기존 값)으로 대상 구성 */
export async function targetFromInput(input: Input, id?: string): Promise<BmcTarget> {
  const prev = id ? (await listServers()).find(x => x.id === id) : undefined
  const c = clean({ name: input.name || "test", ...input }, prev)
  return toTarget({ id: id || "test", ...c })
}
