import { describe, it, expect, vi } from "vitest"
import { Agent } from "undici"
import { trustInfo } from '@/lib/moavi/peertls/agents' // MOAVI: 국가용 ③

// client.ts pulls the connection cache at module load; stub it to keep this
// suite DB-free, exactly like client.test.ts does.
vi.mock("../connections/getConnection", () => ({ invalidateConnectionCache: vi.fn() }))

import { getDefaultAgent, getInsecureAgent } from "./client"

function agentOptions(agent: object): Record<string, any> {
  const key = Object.getOwnPropertySymbols(agent).find((s) => s.description === "options")!
  return (agent as any)[key]
}

describe("PVE undici agents", () => {
  it("caches one default Agent pinned to HTTP/1.1 with a connect timeout", () => {
    const agent = getDefaultAgent()
    expect(agent).toBeInstanceOf(Agent)
    expect(getDefaultAgent()).toBe(agent)
    expect(agentOptions(agent).allowH2).toBe(false)
    expect(trustInfo(agent)).toBeTruthy() // MOAVI: 국가용 ③ 공용 TLS 확인 Agent
    expect(trustInfo(agent)!.timeout).toBeGreaterThan(0)
  })

  it("caches one insecure Agent that only relaxes certificate validation", () => {
    const agent = getInsecureAgent()
    expect(agent).toBeInstanceOf(Agent)
    expect(getInsecureAgent()).toBe(agent)
    expect(agent).toBe(getDefaultAgent()) // MOAVI: 국가용 ③ — 검증 끄기 Agent 는 없음, 둘 다 같은 공용 확인 Agent
    expect(agentOptions(agent).allowH2).toBe(false)
    expect(trustInfo(agent)).toBeTruthy()
  })
})
