// MOAVI 국가용 모드 — 평문·약한 선택지를 보내기 직전에 모두 막음 (국가용 3.1.1·3.1.3·7.3.1·1.1.3·8.1.1)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/national/ 로 복사합니다. 수정은 moavi/overlay 에서.
//
//  기본은 꺼짐: 지금까지와 똑같이 동작 (업그레이드해도 저절로 켜지지 않음)
//  · 저장: settings 의 moavi_national_mode, 반드시 default 테넌트의 { on, at, by } 만 봄. 엔진(core/nationalMode.ts)도 같은 줄을 읽음
//  · 켜기: 설정 > 보안 정책 (최고 관리자). 끄기: 서버 콘솔에서만 — sudo moavi-keys national off
//  · DB 를 못 읽으면 마지막으로 읽은 값, 한 번도 못 읽었으면 켜진 것으로 보고 막음
//  · 나가는 TLS: Node 의 기본 암호 목록(tls.DEFAULT_CIPHERS)을 AES-GCM 만으로 → 다시 시작하지 않고 모든 연결에 적용
//  · 켜는 순간 이미 열려 있던 외부 연결은 끊음 (새로 붙으면서 새 규칙으로 확인)

import net from "node:net"
import tls from "node:tls"

import { buildConnector } from "undici"

import { prisma } from "@/lib/db/prisma"

export const NATIONAL_KEY = "moavi_national_mode"
const CACHE_MS = 15_000
const RETRY_MS = 2_000

/** 나가는 TLS 에 쓰는 암호 모음 — 전방 보안(ECDHE) + AES-GCM (엔진과 같게) */
export const NATIONAL_CIPHERS = [
  "TLS_AES_256_GCM_SHA384", "TLS_AES_128_GCM_SHA256",
  "ECDHE-ECDSA-AES256-GCM-SHA384", "ECDHE-RSA-AES256-GCM-SHA384",
  "ECDHE-ECDSA-AES128-GCM-SHA256", "ECDHE-RSA-AES128-GCM-SHA256",
].join(":")

type State = {
  known: boolean | null
  nextReadAt: number
  reading: Promise<boolean> | null
  originalCiphers: string
  sockets: Set<net.Socket>
}

// 시작 훅·API 경로가 모듈을 따로 가져도 값은 하나 (globalThis)
function state(): State {
  const g = globalThis as any
  return (g.__moaviNational ??= { known: null, nextReadAt: 0, reading: null, originalCiphers: tls.DEFAULT_CIPHERS, sockets: new Set() } satisfies State)
}

function settle(on: boolean): void {
  const s = state()
  const turnedOn = on && s.known === false
  s.known = on
  s.nextReadAt = Date.now() + CACHE_MS
  ;(tls as any).DEFAULT_CIPHERS = on ? NATIONAL_CIPHERS : s.originalCiphers
  if (turnedOn) for (const sock of s.sockets) sock.destroy()
}

export async function nationalMode(): Promise<boolean> {
  const s = state()
  if (s.known !== null && Date.now() < s.nextReadAt) return s.known
  if (s.known === null && Date.now() < s.nextReadAt) return true
  s.reading ??= (async () => {
    try {
      const row = await prisma.setting.findUnique({ where: { key_tenantId: { key: NATIONAL_KEY, tenantId: "default" } } })
      settle((row?.value as any)?.on === true)
    } catch {
      s.nextReadAt = Date.now() + RETRY_MS
    } finally {
      s.reading = null
    }
    return s.known ?? true
  })()
  return s.reading
}

/** 기다릴 수 없는 곳에서 — 마지막으로 읽은 값. 오래됐으면 뒤에서 다시 읽음 */
export function nationalModeNow(): boolean {
  const s = state()
  if (Date.now() >= s.nextReadAt) void nationalMode()
  return s.known ?? true
}

/** 시작 훅에서: 처음 나가는 통신 전에 한 번 읽고, 그 뒤 15초마다 */
export async function startNationalMode(): Promise<void> {
  const g = globalThis as any
  if (!g.__moaviNationalTimer) {
    g.__moaviNationalTimer = setInterval(() => void nationalMode(), CACHE_MS)
    g.__moaviNationalTimer.unref?.()
  }
  await nationalMode()
}

export type NationalSetting = { on: boolean; at?: string; by?: string }

export async function nationalSetting(): Promise<NationalSetting> {
  const row = await prisma.setting.findUnique({ where: { key_tenantId: { key: NATIONAL_KEY, tenantId: "default" } } })
  const v = (row?.value ?? {}) as any
  return { on: v.on === true, at: v.at, by: v.by }
}

/** 켜기 (끄기는 서버 콘솔에서만 — 여기에는 만들지 않음) */
export async function enableNationalMode(by: string): Promise<NationalSetting> {
  const before = await nationalSetting()
  if (before.on) return before
  const value = { on: true, at: new Date().toISOString(), by }
  await prisma.setting.upsert({
    where: { key_tenantId: { key: NATIONAL_KEY, tenantId: "default" } },
    update: { value, updatedAt: new Date() },
    create: { key: NATIONAL_KEY, tenantId: "default", value },
  })
  settle(true)
  const { audit } = await import("@/lib/audit")
  await audit({
    action: "national_mode_changed", category: "security", userEmail: by, tenantId: "default",
    resourceType: "national_mode", resourceId: NATIONAL_KEY, resourceName: "National mode", status: "success",
    details: { before: false, after: true },
  })
  return value
}

export class NationalModeError extends Error {
  code = "MOAVI_NATIONAL_MODE"
}

export const PLAINTEXT_REFUSED = "국가용 모드에서는 암호화되지 않은 통신을 쓸 수 없습니다 / plaintext is not allowed in national mode"

/** 국가용 모드면 거절 (평문으로 보내기 직전에) */
export async function refusePlaintext(what: string): Promise<void> {
  if (await nationalMode()) throw new NationalModeError(`${what}: ${PLAINTEXT_REFUSED}`)
}

const hostOf = (h: string) => h.replace(/^\[|\]$/g, "").toLowerCase()

/** 같은 서버 안(루프백)이거나 MOAVI 컨테이너끼리 쓰는 주소인지 — 외부 통신이 아니므로 http 그대로 */
export function isInternalHost(hostname: string): boolean {
  const h = hostOf(hostname)
  if (h === "localhost" || h === "::1" || /^127\.\d+\.\d+\.\d+$/.test(h) || h === "fusion-mcp") return true
  return [process.env.ORCHESTRATOR_URL, process.env.ORCHESTRATOR_LEADER_URL, process.env.PROXCENTER_REPORTING_URL].some((v) => {
    try { return !!v && hostOf(new URL(v).hostname) === h } catch { return false }
  })
}

export function isPlainExternalUrl(url: unknown): boolean {
  try {
    const u = new URL(String(url))
    return u.protocol === "http:" && !isInternalHost(u.hostname)
  } catch {
    return false // 주소 오류는 원래 검사가 알림
  }
}

export async function refusePlainUrl(url: string): Promise<void> {
  if (isPlainExternalUrl(url)) await refusePlaintext(new URL(url).host)
}

/** 켜는 순간 끊을 외부 연결로 기억 */
export function trackPeerSocket(sock: net.Socket): void {
  const { sockets } = state()
  sockets.add(sock)
  sock.once("close", () => sockets.delete(sock))
}

/** 전역 undici Agent 의 connect — 따로 연결 객체를 주지 않은 모든 fetch·request 가 거침 (다른 주소로 넘겨진 뒤에도) */
export function nationalConnector(): buildConnector.connector {
  const base = buildConnector({ allowH2: false })
  return (opts, callback) => {
    const internal = isInternalHost(opts.hostname)
    const go = () => base(opts, ((err: Error | null, sock: any) => {
      if (sock && !internal) trackPeerSocket(sock)
      ;(callback as any)(err, sock)
    }) as any)
    if (internal) return go()
    nationalMode().then((on) => {
      if (on && opts.protocol === "http:") (callback as any)(new NationalModeError(`${opts.host ?? opts.hostname}: ${PLAINTEXT_REFUSED}`), null)
      else go()
    })
  }
}
