// MOAVI 하드웨어 상태 조회 — 대시보드 위젯(api/v1/moavi/hardware)과 하드웨어 감시(monitor.ts)가 함께 쓰는 캐시
//  서버별 결과를 잠깐(기본 60초) 보관해 같은 BMC 를 연달아 묻지 않음
//  stale: true — 화면용. 오래된 값이라도 있으면 바로 돌려주고 새 값은 뒤에서 읽음 (구형 BMC 는 응답이 몇 초 걸림)
//  같은 BMC 를 동시에 여러 번 읽지 않음 (진행 중인 조회를 함께 기다림). 서버 시작 때 warmUp() 으로 미리 읽어 둠
//  캐시는 여러 사용자가 공유 — 오류는 { ko, en } 로 두고 응답할 때 요청 언어로 고름
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/bmc/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { readHardware, type HwStatus } from "./redfish"
import { toTarget, type BmcServer } from "./store"
import { errText, type Bi } from "@/lib/moavi/i18n"

export const CACHE_MS = 60_000
export const CONCURRENCY = 8

export type StatusEntry = { at: number; key: string; status: HwStatus | null; error: Bi | null }

const g = globalThis as any
const cache: Map<string, StatusEntry> = g.__moaviBmcCache || (g.__moaviBmcCache = new Map())

const inflight: Map<string, Promise<StatusEntry>> = g.__moaviBmcInflight || (g.__moaviBmcInflight = new Map())

/** 서버 하나의 상태 (maxAgeMs 안의 결과가 있으면 그것을 씀, stale 이면 오래된 값도 바로 쓰고 뒤에서 갱신) */
export async function statusOf(s: BmcServer, maxAgeMs = CACHE_MS, opts: { stale?: boolean } = {}): Promise<StatusEntry> {
  // 주소·계정·비밀번호가 바뀌면 캐시를 쓰지 않음
  const key = `${s.host}|${s.username}|${s.passwordEnc}|${s.insecureTLS}`
  const hit = cache.get(s.id)
  if (hit && hit.key === key) {
    if (Date.now() - hit.at < maxAgeMs) return hit
    if (opts.stale) {
      refresh(s, key).catch(() => {})
      return hit
    }
  }
  return refresh(s, key)
}

function refresh(s: BmcServer, key: string): Promise<StatusEntry> {
  const running = inflight.get(s.id)
  if (running) return running
  const p = read(s, key).finally(() => inflight.delete(s.id))
  inflight.set(s.id, p)
  return p
}

async function read(s: BmcServer, key: string): Promise<StatusEntry> {
  let entry: StatusEntry
  try {
    entry = { at: Date.now(), key, status: await readHardware(toTarget(s)), error: null }
  } catch (e: any) {
    const err: Bi = e?.name === "TimeoutError" ? { ko: "BMC 응답 시간 초과", en: "BMC timed out" }
      : e?.cause?.code === "ECONNREFUSED" ? { ko: "BMC 연결 거부", en: "BMC refused the connection" }
      : e?.cause?.code ? { ko: `BMC 연결 실패 (${e.cause.code})`, en: `Could not connect to the BMC (${e.cause.code})` }
      : { ko: errText(e, false).slice(0, 400), en: errText(e, true).slice(0, 400) }
    entry = { at: Date.now(), key, status: null, error: err }
  }
  cache.set(s.id, entry)
  return entry
}

/** 서버 시작 때 — 등록된 BMC 를 미리 읽어 둠 (첫 화면이 BMC 응답을 기다리지 않게) */
export async function warmUp(servers: BmcServer[]) {
  await mapLimited(servers, CONCURRENCY, s => statusOf(s).catch(() => null))
}

export async function mapLimited<T, R>(items: T[], limit: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length)
  let i = 0
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) {
      const idx = i++
      out[idx] = await fn(items[idx])
    }
  }))
  return out
}
