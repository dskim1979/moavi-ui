// @vitest-environment node
// MOAVI 쿠버네티스 앱 설치 — 로그인이 필요한 저장소: 계정이 어디로 가고 어디로 가지 않는지
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.
import { beforeEach, describe, expect, it, vi } from "vitest"

const h = vi.hoisted(() => ({ rows: {} as Record<string, any>, seen: [] as { url: string; auth?: string }[], answer: (_u: string, _a?: string): any => ({}) }))
vi.mock("@/lib/db/prisma", () => {
  const k = (w: any) => `${w.key_tenantId.tenantId}/${w.key_tenantId.key}`
  const setting = { findUnique: async ({ where }: any) => h.rows[k(where)] && { value: h.rows[k(where)] }, upsert: async ({ where, update }: any) => { h.rows[k(where)] = update.value } }

  return { prisma: { setting, $transaction: (fn: any) => fn({ setting, $executeRaw: async () => 0 }) } }
})
vi.mock("@/lib/crypto/secret", () => ({ encryptSecret: (s: string) => `enc:${Buffer.from(s).toString("base64")}`, decryptSecret: (s: string) => Buffer.from(s.slice(4), "base64").toString() }))
vi.mock("undici", async real => ({ ...(await real<any>()), request: async (url: string | URL, o: any) => {
  h.seen.push({ url: String(url), auth: o.headers?.authorization })
  const { status = 200, headers = {}, body = "" } = h.answer(String(url), o.headers?.authorization)
  const { Readable } = await import("node:stream")

  return { statusCode: status, headers, body: Object.assign(Readable.from([Buffer.from(body)]), { dump: async () => undefined }) }
} }))

import { addRepo, dropRepo, listRepos, loginFor, repoInput } from "./repos"
import { listing } from "./source"

const login = { id: "r", username: "bob", password: "PW1" }
const BASIC = `Basic ${Buffer.from("bob:PW1").toString("base64")}`
const INDEX = JSON.stringify({ apiVersion: "v1", entries: { web: [{ name: "web", version: "1.0.0", urls: ["web.tgz"] }] } })
beforeEach(() => { h.rows = {}; h.seen = [] })

describe("saved logins", () => {
  it("keeps the password encrypted, gives it only below the address, and only to its tenant", async () => {
    const input = { name: "main", url: "oci://harbor.x/charts/", username: "bob", password: "PW1" }
    expect(repoInput.safeParse(input).success).toBe(true)
    const r = await addRepo("t", input)
    expect(JSON.stringify([await listRepos("t"), r, h.rows])).not.toContain("PW1")
    expect(await loginFor("t", "oci://harbor.x/charts/web")).toMatchObject({ username: "bob", password: "PW1" })
    for (const url of ["oci://harbor.x/chartsevil/web", "oci://harbor.x.evil/charts/web", "https://harbor.x/charts"]) expect(await loginFor("t", url)).toBeUndefined()
    expect(await loginFor("other", "oci://harbor.x/charts/web")).toBeUndefined()
    await expect(addRepo("t", input)).rejects.toMatchObject({ code: "repoTwice" })
    await dropRepo("t", r.id)
    expect(await listRepos("t")).toEqual([])
  })
  it("takes no address with a login or a way up in it", () => {
    for (const url of ["http://a", "https://u:p@a", "https://a/../b", "oci://a?x", "https://a/%2e%2e/b"]) expect(repoInput.safeParse({ name: "a", url, username: "", password: "" }).success).toBe(false)
  })
})

describe("where the login goes", () => {
  it("to the repository itself, but not to the server it sends us on to", async () => {
    h.answer = (u, a) => (u.startsWith("https://one.x/") ? (a ? { status: 302, headers: { location: "https://cdn.x/index.yaml" } } : { status: 401 }) : { body: INDEX })
    expect((await listing({ url: "https://one.x" }, login) as any).charts).toHaveLength(1)
    expect(h.seen.map(s => [new URL(s.url).host, s.auth])).toEqual([["one.x", BASIC], ["cdn.x", undefined]])
  })
  it("what was read with a login is not given to someone without it", async () => {
    h.answer = (_u, a) => (a === BASIC ? { body: INDEX } : { status: 401 })
    await listing({ url: "https://two.x" }, login)
    await expect(listing({ url: "https://two.x" })).rejects.toMatchObject({ code: "login" })
    await expect(listing({ url: "https://two.x" }, { ...login, password: "old" })).rejects.toMatchObject({ code: "badLogin" })
  })
  it("gets a token from an OCI registry, or uses the login directly when there is no token server", async () => {
    const tags = JSON.stringify({ tags: ["1.0.0"] })
    h.answer = (u, a) => (u.startsWith("https://auth.x/") ? (a === BASIC ? { body: JSON.stringify({ token: "TT" }) } : { status: 401 }) : a === "Bearer TT" ? { body: tags } : { status: 401, headers: { "www-authenticate": 'Bearer realm="https://auth.x/token",service="reg"' } })
    expect(await listing({ url: "oci://reg.x/a/web" }, login)).toBeTruthy()
    h.answer = (_u, a) => (a === BASIC ? { body: tags } : { status: 401, headers: { "www-authenticate": 'Basic realm="x"' } })
    expect(await listing({ url: "oci://plain.x/a/web" }, login)).toBeTruthy()
    h.answer = () => ({ status: 401, headers: { "www-authenticate": 'Basic realm="x"' } })
    await expect(listing({ url: "oci://wrong.x/a/web" }, login)).rejects.toMatchObject({ code: "badLogin" })
  })
})
