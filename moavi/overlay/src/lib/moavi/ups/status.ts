// MOAVI UPS 상태 캐시 — 화면(api/v1/moavi/ups)과 하드웨어 감시(lib/moavi/bmc/monitor.ts)가 함께 씀
//  UPS 별 결과를 잠깐(60초) 보관, 같은 UPS 를 동시에 여러 번 묻지 않음. 오류는 { ko, en } 로 보관
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/ups/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { errText, type Bi } from "@/lib/moavi/i18n"

import { readUps, type UpsStatus } from "./read"
import { upsTarget, type UpsDevice } from "./store"

export const UPS_CACHE_MS = 60_000
export type UpsEntry = { at: number; key: string; status: UpsStatus | null; error: Bi | null }

const g = globalThis as any
const cache: Map<string, UpsEntry> = g.__moaviUpsCache || (g.__moaviUpsCache = new Map())
const inflight: Map<string, Promise<UpsEntry>> = g.__moaviUpsInflight || (g.__moaviUpsInflight = new Map())

export function upsErrorText(e: any): Bi {
  if (e?.code === "SNMP_TIMEOUT") {
    return { ko: "UPS 응답 없음 — 주소·포트(UDP 161)·커뮤니티 문자열, UPS 네트워크 카드의 SNMP v1/v2c 사용·접근 허용 주소를 확인하세요",
      en: "No response from the UPS — check the address, port (UDP 161), community string, and that SNMP v1/v2c is enabled on the UPS network card with this server allowed" }
  }
  if (e && typeof e.ko === "string") return { ko: e.ko, en: e.en || e.ko }
  return { ko: errText(e, false).slice(0, 300), en: errText(e, true).slice(0, 300) }
}

export async function upsStatusOf(d: UpsDevice, maxAgeMs = UPS_CACHE_MS, opts: { stale?: boolean } = {}): Promise<UpsEntry> {
  const key = `${d.host}|${d.port}|${d.communityEnc}`
  const hit = cache.get(d.id)
  if (hit && hit.key === key) {
    if (Date.now() - hit.at < maxAgeMs) return hit
    if (opts.stale) { refresh(d, key).catch(() => {}); return hit }
  }
  return refresh(d, key)
}

function refresh(d: UpsDevice, key: string): Promise<UpsEntry> {
  const running = inflight.get(d.id)
  if (running) return running
  const p = (async (): Promise<UpsEntry> => {
    let entry: UpsEntry
    try {
      entry = { at: Date.now(), key, status: await readUps(upsTarget(d)), error: null }
    } catch (e) {
      entry = { at: Date.now(), key, status: null, error: upsErrorText(e) }
    }
    cache.set(d.id, entry)
    return entry
  })().finally(() => inflight.delete(d.id))
  inflight.set(d.id, p)
  return p
}
