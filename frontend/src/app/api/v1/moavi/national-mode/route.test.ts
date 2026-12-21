// 국가용 모드 API — 최고 관리자만 켤 수 있고, 화면에서는 끌 수 없음
import { beforeEach, expect, it, vi } from "vitest"

const s = vi.hoisted(() => ({ denied: null as any, ctx: null as any, user: null as any, findings: [] as any[], enabled: [] as string[] }))
vi.mock("@/lib/rbac", () => ({ PERMISSIONS: { ADMIN_COMPLIANCE: "x" }, checkPermission: async () => s.denied, getRBACContext: async () => s.ctx }))
vi.mock("@/lib/audit/withAudit", () => ({ withAudit: (_o: any, h: any) => h }))
vi.mock("@/lib/db/prisma", () => ({ prisma: { user: { findUnique: async () => s.user } } }))
vi.mock("@/lib/moavi/national/preflight", () => ({ nationalPreflight: async () => s.findings }))
vi.mock("@/lib/moavi/national/mode", () => ({
  nationalMode: async () => false, nationalSetting: async () => ({ on: false }),
  enableNationalMode: async (by: string) => { s.enabled.push(by); return { on: true, by } },
}))

import { GET, POST } from "./route"

const post = (body: any) => (POST as any)(new Request("http://t/", { method: "POST", body: JSON.stringify(body) })) as Promise<Response>
beforeEach(() => Object.assign(s, { denied: null, ctx: { userId: "u", isAdmin: true }, user: { email: "a@t", authProvider: "credentials" }, findings: [], enabled: [] }))

it("권한: 로그인 필요, 관리자가 아니면 켜짐 여부만, 최고 관리자가 아니면 켤 수 없음", async () => {
  s.ctx = null
  expect((await GET(new Request("http://t/"))).status).toBe(401)
  s.ctx = { userId: "u", isAdmin: false }
  s.denied = new Response(null, { status: 403 })
  expect(await (await GET(new Request("http://t/?check=1"))).json()).toEqual({ data: { on: false } })
  s.denied = null
  expect((await post({ on: true })).status).toBe(403)
  expect(s.enabled).toEqual([])
})
it("끄기는 거절", async () => {
  const r = await post({ on: false })
  expect([r.status, (await r.json()).code]).toEqual([403, "CONSOLE_ONLY"])
})
it("멈출 것이 있으면 확인해야 켜짐", async () => {
  s.findings = [{ kind: "syslog" }]
  expect((await post({ on: true })).status).toBe(409)
  expect((await post({ on: true, accept: true })).status).toBe(200)
  expect(s.enabled).toEqual(["a@t"])
})
it("LDAP 로 로그인한 관리자가 LDAP 가 막히는데 켜려 하면 거절", async () => {
  s.user.authProvider = "ldap"
  s.findings = [{ kind: "ldap" }]
  const r = await post({ on: true, accept: true })
  expect([r.status, (await r.json()).code]).toEqual([409, "SELF_LOCKOUT"])
  expect(s.enabled).toEqual([])
})
