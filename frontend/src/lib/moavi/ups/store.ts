// MOAVI UPS 등록 정보 — settings 'moavi_ups' 한 행 (provider 테넌트)
//  SNMP v2c 커뮤니티 문자열은 encryptSecret 으로 암호화해 저장하고 화면·API 로 내보내지 않음 (BMC 비밀번호와 같은 방식)
//  조회 전용 커뮤니티(read-only)를 쓰도록 화면에서 안내
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/ups/ 로 복사합니다. 수정은 moavi/overlay 에서.

import crypto from "crypto"

import { getSetting, setSetting } from "@/lib/db/settings"
import { decryptSecret, encryptSecret } from "@/lib/crypto/secret"
import { bi } from "@/lib/moavi/i18n"

import type { SnmpTarget } from "./snmp"

export const UPS_SETTING_KEY = "moavi_ups"
export const UPS_TENANT = "default"
const MAX_DEVICES = 200

export type UpsDevice = { id: string; name: string; host: string; port: number; communityEnc: string; location?: string }
export type UpsDevicePublic = Omit<UpsDevice, "communityEnc"> & { hasCommunity: boolean }

export async function listUps(): Promise<UpsDevice[]> {
  const v = await getSetting<{ devices?: UpsDevice[] }>(UPS_SETTING_KEY, UPS_TENANT).catch(() => null)
  return Array.isArray(v?.devices) ? v!.devices! : []
}

async function save(devices: UpsDevice[]) {
  await setSetting(UPS_SETTING_KEY, UPS_TENANT, { devices })
}

export function upsPublic(d: UpsDevice): UpsDevicePublic {
  const { communityEnc, ...rest } = d
  return { ...rest, hasCommunity: !!communityEnc }
}

export function upsTarget(d: Pick<UpsDevice, "host" | "port" | "communityEnc">): SnmpTarget {
  return { host: d.host, port: d.port, community: decryptSecret(d.communityEnc), timeoutMs: 3000, retries: 1 }
}

/** 주소: IPv4·IPv6·호스트 이름만 (경로·계정 금지) */
export function normalizeUpsHost(input: string): string {
  const raw = String(input || "").trim().replace(/^(snmp|udp):\/\//i, "")
  if (!raw || raw.length > 253 || !/^[A-Za-z0-9.\-:]+$/.test(raw)) throw bi("UPS 주소가 올바르지 않습니다", "Invalid UPS address")
  return raw
}

type Input = { name?: string; host?: string; port?: number | string; community?: string; location?: string }

function clean(input: Input, prev?: UpsDevice): Omit<UpsDevice, "id"> {
  const name = String(input.name ?? prev?.name ?? "").trim().slice(0, 80)
  if (!name) throw bi("이름을 입력하세요", "Enter a name")
  const host = normalizeUpsHost(String(input.host ?? prev?.host ?? ""))
  const port = Number(input.port ?? prev?.port ?? 161)
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw bi("포트는 1~65535 사이여야 합니다", "The port must be between 1 and 65535")
  const community = typeof input.community === "string" && input.community !== "" ? input.community : null
  if (community && (community.length > 64 || /[\r\n]/.test(community))) throw bi("커뮤니티 문자열이 올바르지 않습니다", "Invalid community string")
  if (!community && !prev?.communityEnc) throw bi("SNMP 커뮤니티 문자열을 입력하세요", "Enter the SNMP community string")
  return {
    name, host, port,
    communityEnc: community ? encryptSecret(community) : prev!.communityEnc,
    location: String(input.location ?? prev?.location ?? "").trim().slice(0, 120) || undefined,
  }
}

export async function addUps(input: Input): Promise<UpsDevice> {
  const all = await listUps()
  if (all.length >= MAX_DEVICES) throw bi(`최대 ${MAX_DEVICES}대까지 등록할 수 있습니다`, `Up to ${MAX_DEVICES} UPS units can be registered`)
  const d: UpsDevice = { id: crypto.randomUUID(), ...clean(input) }
  if (all.some(x => x.host === d.host && x.port === d.port)) throw bi("이미 등록된 UPS 주소입니다", "This UPS address is already registered")
  await save([...all, d])
  return d
}

export async function updateUps(id: string, input: Input): Promise<UpsDevice> {
  const all = await listUps()
  const i = all.findIndex(x => x.id === id)
  if (i < 0) throw bi("등록 정보를 찾지 못했습니다", "Registration not found")
  const d: UpsDevice = { id, ...clean(input, all[i]) }
  if (all.some(x => x.id !== id && x.host === d.host && x.port === d.port)) throw bi("이미 등록된 UPS 주소입니다", "This UPS address is already registered")
  all[i] = d
  await save(all)
  return d
}

export async function removeUps(id: string) {
  await save((await listUps()).filter(x => x.id !== id))
}

/** 저장 전 연결 시험: 입력값(커뮤니티를 비워 두면 기존 값) */
export async function upsTargetFromInput(input: Input, id?: string): Promise<SnmpTarget> {
  const prev = id ? (await listUps()).find(x => x.id === id) : undefined
  return upsTarget(clean({ name: input.name || "test", ...input }, prev))
}
