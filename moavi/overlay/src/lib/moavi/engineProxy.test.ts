// MOAVI 엔진 연결 — 주소(ORCHESTRATOR_URL)·인증 헤더·문맥 헤더·엔진이 없을 때의 응답 시험
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { afterEach, describe, expect, it, vi } from "vitest"

vi.mock("@/lib/orchestrator/actor", () => ({ actorHeaders: vi.fn(async () => ({ "X-MOAVI-Actor-Email": "a@b.c" })) }))

// headers.ts 는 ORCHESTRATOR_API_KEY 를 불러올 때 읽으므로 환경을 정한 뒤 새로 불러옴
async function load() {
  vi.resetModules()
  return import("./engineProxy")
}

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

const ctxOf = (h: any) => JSON.parse(Buffer.from(String(h["X-MOAVI-Context"]), "base64url").toString("utf8"))

describe("engine proxy", () => {
  it("uses ORCHESTRATOR_URL and the upstream key header, returns JSON or the orchestrator error shape", async () => {
    vi.stubEnv("ORCHESTRATOR_URL", "http://engine:8080/")
    vi.stubEnv("ORCHESTRATOR_API_KEY", "k1")
    const { engineJson, engineUrl } = await load()
    const fetchMock = vi.fn(async (url: string, init: RequestInit) => {
      if (url.endsWith("/bad")) return new Response(JSON.stringify({ error: "nope", code: "X" }), { status: 409 })

      return new Response(JSON.stringify({ url, method: init.method, headers: init.headers, body: init.body }))
    })

    vi.stubGlobal("fetch", fetchMock)
    expect(engineUrl()).toBe("http://engine:8080")
    const out = await engineJson("PUT", "/changes/settings", { a: 1 })

    expect(out).toMatchObject({
      url: "http://engine:8080/api/v1/changes/settings",
      method: "PUT",
      headers: { "X-API-Key": "k1", "X-MOAVI-Actor-Email": "a@b.c", "Content-Type": "application/json" },
      body: '{"a":1}',
    })
    await expect(engineJson("GET", "/bad")).rejects.toThrow(/^Orchestrator 409: .*nope/)
  })

  it("engineCall sends JSON with X-MOAVI-Context and throws the engine error", async () => {
    vi.stubEnv("ORCHESTRATOR_URL", "http://engine:8080")
    const { engineCall, EngineError } = await load()
    const fetchMock = vi.fn(async (url: string, init: RequestInit) => {
      if (url.includes("/bad")) return new Response(JSON.stringify({ error: "denied", code: "LICENSE_REQUIRED" }), { status: 403 })

      return new Response(JSON.stringify({ url, method: init.method, headers: init.headers, body: init.body }))
    })

    vi.stubGlobal("fetch", fetchMock)
    const out = await engineCall("POST", "/moavi/deploy?action=plan", { n: 1 }, { en: true, tenantId: "default" })

    expect(out.url).toBe("http://engine:8080/api/v1/moavi/deploy?action=plan")
    expect(out.body).toBe('{"n":1}')
    expect(ctxOf(out.headers)).toEqual({ en: true, tenantId: "default" })
    const get = await engineCall("GET", "/moavi/deploy", { ignored: true })

    expect(get.body).toBeUndefined()
    const err = await engineCall("GET", "/moavi/bad").catch(e => e)

    expect(err).toBeInstanceOf(EngineError)
    expect(err).toMatchObject({ status: 403, code: "LICENSE_REQUIRED", message: "denied" })
  })

  it("no engine → relay 503 ENGINE_UNAVAILABLE, call throws", async () => {
    vi.stubEnv("ORCHESTRATOR_URL", "")
    const { engineCall, engineRelay } = await load()
    const res = await engineRelay(new Request("http://x/api/v1/moavi/gpu"), "/moavi/gpu", {})

    expect(res.status).toBe(503)
    expect(await res.json()).toMatchObject({ code: "ENGINE_UNAVAILABLE" })
    await expect(engineCall("GET", "/moavi/ai/checks")).rejects.toMatchObject({ status: 503, code: "ENGINE_UNAVAILABLE" })

    // 주소는 있지만 닿지 않음
    vi.stubEnv("ORCHESTRATOR_URL", "http://engine:8080")
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("fetch failed") }))
    const res2 = await engineRelay(new Request("http://x/api/v1/moavi/gpu", { headers: { cookie: "NEXT_LOCALE=en" } }), "/moavi/gpu", {})

    expect(res2.status).toBe(503)
    expect((await res2.json()).error).toMatch(/Cannot reach the MOAVI engine/)
  })
})
