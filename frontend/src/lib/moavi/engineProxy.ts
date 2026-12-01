// MOAVI 엔진 연결 (moavi/docs/engine-separation.md) — 유료 기능은 모두 비공개 엔진(engine 컨테이너)이 처리
//  주소: upstream 과 같은 ORCHESTRATOR_URL (설치 스크립트가 http://engine:8080 으로 둠)
//  인증: upstream 과 같은 헤더 — X-API-Key = ORCHESTRATOR_API_KEY + 사용자 헤더(X-MOAVI-Actor-*) (lib/orchestrator/headers.ts orchestratorHeaders)
//  frontend 에는 유료 기능의 로직·라이선스 판정이 없음 — 라우트는 로그인·테넌트·권한만 판단하고 그 결과를 'X-MOAVI-Context' 로 넘김
//  엔진이 없거나 닿지 않으면: engineRelay → 503 { error, code: "ENGINE_UNAVAILABLE" } / engineFetch·engineJson·engineCall → EngineError(503) throw
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { orchestratorHeaders } from "@/lib/orchestrator/headers"

import { requestIsEnglish } from "./i18n"

export const ENGINE_UNAVAILABLE = "ENGINE_UNAVAILABLE"

/** 엔진 호출 오류 — status·code 는 엔진의 답 그대로 (엔진이 없으면 503 ENGINE_UNAVAILABLE, 한국어·영문 함께) */
export class EngineError extends Error {
  status: number
  code?: string
  body?: unknown
  ko?: string
  en?: string
  constructor(status: number, message: string, code?: string, body?: unknown) {
    super(message)
    this.name = "EngineError"
    this.status = status
    this.code = code
    this.body = body
  }
}

function unavailable(detail?: string): EngineError {
  const e = new EngineError(503, "MOAVI engine is not available", ENGINE_UNAVAILABLE)
  e.ko = `MOAVI 엔진에 연결할 수 없습니다${detail ? ` (${detail})` : ""} — 엔진 컨테이너와 ORCHESTRATOR_URL 설정을 확인하세요`
  e.en = `Cannot reach the MOAVI engine${detail ? ` (${detail})` : ""} — check the engine container and ORCHESTRATOR_URL`
  e.message = e.en
  return e
}

/** 엔진이 없을 때의 응답 (503) */
export function engineUnavailableResponse(en: boolean, detail?: string): Response {
  const e = unavailable(detail)
  return Response.json({ error: en ? e.en : e.ko, code: ENGINE_UNAVAILABLE }, { status: 503, headers: { "Cache-Control": "no-store" } })
}

export function engineUrl(): string {
  return String(process.env.ORCHESTRATOR_URL || "").replace(/\/+$/, "")
}

const apiPath = (path: string) => `/api/v1${path.startsWith("/") ? path : `/${path}`}`
const contextHeader = (context: Record<string, unknown>) => Buffer.from(JSON.stringify(context ?? {})).toString("base64url")

/** fetch — 엔진 주소가 없거나 연결·시간 초과로 실패하면 EngineError(503 ENGINE_UNAVAILABLE) */
async function send(path: string, init: { method: string; headers: Record<string, string>; body?: BodyInit; timeoutMs: number }): Promise<Response> {
  const base = engineUrl()
  if (!base) throw unavailable("ORCHESTRATOR_URL")
  try {
    return await fetch(`${base}${apiPath(path)}`, {
      method: init.method,
      headers: await orchestratorHeaders(init.headers),
      body: init.body,
      cache: "no-store",
      signal: AbortSignal.timeout(init.timeoutMs),
    })
  } catch (e: any) {
    throw unavailable(String(e?.cause?.code || e?.name || e?.message || e).slice(0, 80))
  }
}

/** 엔진에 요청 → Response 그대로 (엔진이 없으면 EngineError throw) */
export async function engineFetch(method: string, path: string, body?: unknown, timeoutMs = 120_000): Promise<Response> {
  const m = method.toUpperCase()
  const hasBody = body !== undefined && m !== "GET" && m !== "HEAD"
  return send(path, {
    method: m,
    headers: hasBody ? { "Content-Type": "application/json" } : {},
    body: hasBody ? (typeof body === "string" ? body : JSON.stringify(body)) : undefined,
    timeoutMs,
  })
}

/**
 * MOAVI 전용 API 라우트(app/api/v1/moavi/*)를 엔진으로 넘김 — 권한·테넌트·언어 판단은 frontend 라우트가 먼저 하고,
 * 그 결과(context: 영문 여부·테넌트·관리 권한 등)를 'X-MOAVI-Context' 헤더(base64url JSON)로 함께 보냄.
 * 엔진의 답(상태·본문·내용 형식)을 그대로 돌려줌. 엔진이 없으면 503 { error, code: "ENGINE_UNAVAILABLE" }
 */
export async function engineRelay(req: Request, path: string, context: Record<string, unknown> = {}): Promise<Response> {
  const method = req.method.toUpperCase()
  const url = new URL(req.url)
  const hasBody = method !== "GET" && method !== "HEAD"
  let res: Response
  try {
    res = await send(`${path}${url.search}`, {
      method,
      headers: {
        ...(hasBody ? { "Content-Type": req.headers.get("content-type") || "application/json" } : {}),
        "X-MOAVI-Context": contextHeader(context),
      },
      body: hasBody ? await req.text() : undefined,
      timeoutMs: 300_000,
    })
  } catch (e: any) {
    if (e instanceof EngineError && e.code === ENGINE_UNAVAILABLE) {
      return Response.json({ error: requestIsEnglish(req) ? e.en : e.ko, code: ENGINE_UNAVAILABLE }, { status: 503, headers: { "Cache-Control": "no-store" } })
    }
    throw e
  }
  const headers = new Headers()

  for (const h of ["content-type", "content-disposition", "cache-control"]) {
    const v = res.headers.get(h)

    if (v) headers.set(h, v)
  }

  return new Response(res.body, { status: res.status, headers })
}

/** 엔진에 요청 → JSON (실패면 orchestrator 와 같은 'Orchestrator <상태>: <본문>' 오류, 엔진이 없으면 EngineError) */
export async function engineJson<T = any>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await engineFetch(method, path, body)
  const text = await res.text()

  if (!res.ok) throw new Error(`Orchestrator ${res.status}: ${text || res.statusText}`)

  return (text ? JSON.parse(text) : null) as T
}

/**
 * 엔진의 MOAVI 전용 API 를 서버 안에서 부름 (AI 도구·지원 번들 등 — 라우트를 거치지 않는 곳)
 *  method·path(쿼리 포함, /api/v1 뒤)·body(JSON)·context(X-MOAVI-Context — 라우트가 engineRelay 에 넘기는 것과 같은 모양)
 *  → 엔진의 JSON 답. 실패면 EngineError { status, code, message = 엔진의 error 문구, body = 엔진의 답 }
 */
export async function engineCall<T = any>(method: string, path: string, body?: unknown, context: Record<string, unknown> = {}): Promise<T> {
  const m = method.toUpperCase()
  const hasBody = body !== undefined && m !== "GET" && m !== "HEAD"
  const res = await send(path, {
    method: m,
    headers: { ...(hasBody ? { "Content-Type": "application/json" } : {}), "X-MOAVI-Context": contextHeader(context) },
    body: hasBody ? JSON.stringify(body) : undefined,
    timeoutMs: 120_000,
  })
  const text = await res.text()
  let data: any = null

  try {
    data = text ? JSON.parse(text) : null
  } catch {
    data = text
  }
  if (!res.ok) {
    const msg = (data && typeof data === "object" && typeof data.error === "string" && data.error) || (typeof data === "string" && data.slice(0, 300)) || `${res.status} ${res.statusText}`
    throw new EngineError(res.status, msg, data && typeof data === "object" ? data.code : undefined, data)
  }

  return data as T
}
