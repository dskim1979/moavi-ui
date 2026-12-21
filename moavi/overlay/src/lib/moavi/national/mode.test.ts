// 국가용 모드 — 켜짐이면 실제로 보내지 않는지, 꺼짐이면 지금까지와 같은지 (가짜 서버에 실제로 접속)
import crypto from "node:crypto"
import dgram from "node:dgram"
import http from "node:http"
import https from "node:https"
import net from "node:net"
import type { AddressInfo } from "node:net"
import tls from "node:tls"

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"

const db = vi.hoisted(() => ({ pins: [] as any[], plain: [] as any[], settings: {} as Record<string, any>, audits: [] as any[], fail: false, connections: [] as any[], ldap: null as any, writes: [] as string[] }))
vi.mock("@/lib/db/prisma", () => ({
  prisma: {
    setting: {
      findUnique: async ({ where }: any) => {
        if (db.fail) throw new Error("db down")
        const { key, tenantId } = where.key_tenantId
        return tenantId === "default" && key in db.settings ? { value: db.settings[key] } : null
      },
      upsert: async ({ create }: any) => { db.settings[create.key] = create.value },
    },
    ldapConfig: { findUnique: async () => db.ldap },
    oidcConfig: { findMany: async () => [] },
    connection: { findMany: async () => db.connections },
    $executeRawUnsafe: async (sql: string) => { db.writes.push(sql); return 1 },
    $queryRawUnsafe: async (sql: string) =>
      /moavi_tls_state/.test(sql) ? [{ value: "done" }] : /moavi_tls_pins/.test(sql) ? db.pins : /moavi_tls_plain/.test(sql) ? db.plain : [],
  },
}))
vi.mock("@/lib/audit", () => ({ audit: async (e: any) => { db.audits.push(e); return "id" } }))

import { Agent, request } from "undici"

import { validateAIUrl } from "@/lib/ai/url-guard"
import { generateFingerprint } from "@/lib/alerts/fingerprint"
import { oidcFetchDispatcher, oidcOpenidAgent } from "@/lib/auth/oidcProxy"
import { fetchExporterMetrics } from "@/lib/ceph/exporter"
import { sendMail, type SmtpConfig } from "@/lib/moavi/mail/smtp"
import { connectionTlsGate } from "@/lib/moavi/peertls/gate"
import { certInfoFromPem, connectVerified, decide, invalidateTlsCache, trustedConnector } from "@/lib/moavi/peertls/trust"
import { snmpGet } from "@/lib/moavi/ups/snmp"
import { sendOnce, SyslogSender } from "@/lib/syslog/transport"
import { createRfc2136Provider } from "@/lib/tls/dns/providers/rfc2136"
import { generateSelfSigned } from "@/lib/tls/selfSigned"

import { enableNationalMode, isInternalHost, NATIONAL_CIPHERS, NATIONAL_KEY, nationalConnector, nationalMode } from "./mode"
import { nationalPreflight } from "./preflight"

// 0.0.0.0 은 이 컴퓨터에 붙지만 '같은 서버 안 주소'로 보지 않음 → 외부 주소 대신 씀
const EXT = "0.0.0.0"
const st = () => (globalThis as any).__moaviNational
const set = (on: boolean) => {
  st().known = on
  st().nextReadAt = Number.POSITIVE_INFINITY
  ;(tls as any).DEFAULT_CIPHERS = on ? NATIONAL_CIPHERS : st().originalCiphers
  invalidateTlsCache()
}
const listen = (s: any) => new Promise<number>((r) => s.listen(0, "0.0.0.0", () => r((s.address() as AddressInfo).port)))

let web: http.Server, webPort = 0, hits = 0
let peer: https.Server, peerPort = 0, certPem = "", expiredPem = "", ciphers: string[] = []

beforeAll(async () => {
  web = http.createServer((_q, a) => { hits++; a.end("ok") })
  webPort = await listen(web)
  const c = await generateSelfSigned({ commonName: "peer.test", sanNames: ["peer.test"] })
  certPem = c.certPem
  peer = https.createServer({ cert: c.certPem, key: c.keyPem }, (_q, a) => a.end("ok"))
  peer.on("secureConnection", (s) => ciphers.push(s.getCipher().name))
  peerPort = await listen(peer)
}, 30_000)
afterAll(() => { web.close(); peer.close() })
beforeEach(() => {
  Object.assign(db, { pins: [], plain: [], settings: {}, audits: [], fail: false, connections: [], ldap: null, writes: [] })
  hits = 0; ciphers = []
  set(false)
})
afterEach(() => set(false))

const pin = (o: any = {}) => ({ host: EXT, port: peerPort, fingerprint: certInfoFromPem(certPem).fingerprint, source: "admin", confirmed_at: new Date(), not_after: new Date(Date.now() + 1e9), first_seen_at: new Date(), ...o })

describe("상태 읽기", () => {
  const reset = () => Object.assign(st(), { known: null, nextReadAt: 0, reading: null })
  it("값이 없으면 꺼짐, default 테넌트의 on 만 봄", async () => {
    reset(); expect(await nationalMode()).toBe(false)
    db.settings[NATIONAL_KEY] = { on: true }
    st().nextReadAt = 0; expect(await nationalMode()).toBe(true)
    expect(tls.DEFAULT_CIPHERS).toBe(NATIONAL_CIPHERS)
  })
  it("DB 를 한 번도 못 읽으면 막고, 읽은 적이 있으면 마지막 값", async () => {
    db.fail = true
    reset(); expect(await nationalMode()).toBe(true)
    Object.assign(st(), { known: false, nextReadAt: 0 }); expect(await nationalMode()).toBe(false)
  })
  it("켜기: 저장하고 전·후 값을 감사기록에, 이미 켜져 있으면 다시 쓰지 않음", async () => {
    await enableNationalMode("admin@test")
    expect(db.settings[NATIONAL_KEY]).toMatchObject({ on: true, by: "admin@test" })
    expect(db.audits).toEqual([expect.objectContaining({ action: "national_mode_changed", userEmail: "admin@test", details: { before: false, after: true } })])
    await enableNationalMode("other@test")
    expect(db.audits).toHaveLength(1)
  })
  it("컨테이너끼리·루프백만 안쪽 주소", () => {
    vi.stubEnv("ORCHESTRATOR_URL", "http://engine:8080")
    expect(["localhost", "127.0.0.1", "[::1]", "engine", "fusion-mcp"].every(isInternalHost)).toBe(true)
    expect(["10.0.0.1", "engine.example.com", "127.0.0.1.example.com", "localhost.example.com"].some(isInternalHost)).toBe(false)
    vi.unstubAllEnvs()
  })
})

describe("http 연결", () => {
  const get = (dispatcher: Agent, host: string) => request(`http://${host}:${webPort}/`, { dispatcher }).then((r) => r.body.text())
  it.each([["전역", () => new Agent({ connect: nationalConnector() as any })], ["하이퍼바이저", () => new Agent({ connect: trustedConnector({ host: "", port: 443 }) as any })]])("%s 연결 객체: 켜지면 외부 http 만 막음", async (_n, make) => {
    expect(await get(make(), EXT)).toBe("ok")
    set(true)
    await expect(get(make(), EXT)).rejects.toThrow(/국가용 모드/)
    expect(hits).toBe(1)
    expect(await get(make(), "127.0.0.1")).toBe("ok")
  })
  it("켜는 순간 이미 열려 있던 외부 연결을 끊음", async () => {
    const a = new Agent({ connect: trustedConnector({ host: "", port: 443 }) as any })
    await get(a, EXT)
    expect(st().sockets.size).toBeGreaterThan(0)
    await enableNationalMode("admin@test")
    await vi.waitFor(() => expect(st().sockets.size).toBe(0))
    await expect(get(a, EXT)).rejects.toThrow(/국가용 모드/)
  })
  it("AI·Ceph exporter·SSO", async () => {
    await expect(validateAIUrl("http://10.0.0.1:11434")).resolves.toBe("http://10.0.0.1:11434")
    expect(await fetchExporterMetrics(EXT, webPort)).toBe("ok")
    expect(oidcOpenidAgent(null, "http://idp.test", {} as any)).toBe(false)
    set(true)
    await expect(validateAIUrl("http://10.0.0.1:11434")).rejects.toThrow(/국가용 모드/)
    await expect(validateAIUrl("http://127.0.0.1:11434")).resolves.toBeTruthy()
    await expect(fetchExporterMetrics(EXT, webPort)).rejects.toThrow(/national mode/)
    expect(() => oidcOpenidAgent(null, "http://idp.test", {} as any)).toThrow(/국가용 모드/)
    expect(() => oidcFetchDispatcher({ proxyUrl: "http://proxy.test:3128", proxyUsername: "u", proxyPassword: "p" } as any, "https://idp.test", {} as any)).toThrow(/국가용 모드/)
    expect(oidcFetchDispatcher(null, "https://idp.test", {} as any)).toBeUndefined()
  })
})

describe("서버 인증서", () => {
  const raw = () => Buffer.from(new crypto.X509Certificate(certPem).raw)
  const fp = () => certInfoFromPem(certPem).fingerprint
  it("판정: 관리자가 확인한 지문만", () => {
    const base = { raw: raw(), caVerified: false, autoPin: true, clusterFingerprints: [fp()] }
    expect(decide({ ...base, pin: null })).toMatchObject({ ok: true })
    expect(decide({ ...base, pin: null, national: { confirmed: false } })).toMatchObject({ ok: false, reason: "unknown" })
    expect(decide({ ...base, pin: fp(), national: { confirmed: false } })).toMatchObject({ ok: false, reason: "unknown" })
    expect(decide({ ...base, pin: fp(), national: { confirmed: true } })).toMatchObject({ ok: true, via: "pin" })
    vi.useFakeTimers({ now: Date.now() + 50 * 365 * 86400_000 })
    expect(decide({ ...base, pin: fp(), national: { confirmed: true } })).toMatchObject({ ok: false, reason: "expired" })
    expect(decide({ ...base, pin: fp() })).toMatchObject({ ok: true })
    vi.useRealTimers()
  })
  it.each([["자동 고정", { source: "auto", confirmed_at: null }, false], ["클러스터", { source: "cluster" }, false], ["관리자", {}, true]])("실제 연결: %s 지문", async (_n, o, ok) => {
    db.pins = [pin(o)]
    set(false)
    ;(await connectVerified({ host: EXT, port: peerPort })).destroy()
    set(true)
    const p = connectVerified({ host: EXT, port: peerPort, autoPin: true })
    if (ok) (await p).destroy()
    else await expect(p).rejects.toThrow(/신뢰할 수 없습니다/)
  })
  it("AES-GCM 이 아닌 서버에는 연결하지 않음", async () => {
    const c = await generateSelfSigned({ commonName: "old.test", sanNames: ["old.test"] })
    const old = https.createServer({ cert: c.certPem, key: c.keyPem, maxVersion: "TLSv1.2", ciphers: "ECDHE-RSA-AES256-SHA384:ECDHE-ECDSA-AES256-SHA384:ECDHE-RSA-AES256-SHA:ECDHE-ECDSA-AES256-SHA:ECDHE-RSA-CHACHA20-POLY1305:ECDHE-ECDSA-CHACHA20-POLY1305" })
    old.on("tlsClientError", () => {})
    const port = await listen(old)
    db.pins = [pin({ port, fingerprint: certInfoFromPem(c.certPem).fingerprint })]
    set(false)
    ;(await connectVerified({ host: EXT, port })).destroy()
    set(true)
    await expect(connectVerified({ host: EXT, port })).rejects.toThrow(/handshake/i)
    old.close()
  })
  it("등록 관문: http 거절, '인증서 확인 안 함'이어도 확인받음", async () => {
    const url = `https://${EXT}:${peerPort}`
    expect(await connectionTlsGate({ url: `http://${EXT}:1`, type: "pve" })).toBeNull()
    expect(await connectionTlsGate({ url, type: "pve", insecure: true })).toBeNull()
    set(true)
    expect(await (await connectionTlsGate({ url: `http://${EXT}:1`, type: "pve" }))!.json()).toMatchObject({ code: "PLAINTEXT_URL" })
    const r = await connectionTlsGate({ url, type: "pve", insecure: true })
    expect(r!.status).toBe(409)
    db.pins = [pin()]; invalidateTlsCache()
    expect(await connectionTlsGate({ url, type: "pve", insecure: true })).toBeNull()
    db.pins = [pin({ source: "auto", confirmed_at: null })]; invalidateTlsCache()
    expect((await connectionTlsGate({ url, type: "pve", insecure: true }))!.status).toBe(409)
  })
})

describe("평문 프로토콜", () => {
  it("syslog UDP·TCP", async () => {
    const got: string[] = []
    const u = dgram.createSocket("udp4").on("message", (m) => got.push(String(m)))
    await new Promise<void>((r) => u.bind(0, "0.0.0.0", r))
    const dest = (transport: string, port: number) => ({ id: "d", name: "siem", enabled: true, host: EXT, port, transport, framing: "lf", format: "rfc5424", facility: 13, categories: [], tls: { verify: true, ca: "", serverName: "" } }) as any
    const port = u.address().port
    set(true)
    expect(await sendOnce(dest("udp", port), "secret")).toMatchObject({ ok: false })
    expect(await sendOnce(dest("tcp", webPort), "secret")).toMatchObject({ ok: false })
    const s = new SyslogSender(dest("udp", port))
    s.send("secret")
    expect(s.status).toMatchObject({ failed: 1, sent: 0 })
    set(false)
    s.send("hello")
    await vi.waitFor(() => expect(got).toEqual(["hello"]))
    s.close(); u.close()
  })
  it("메일: STARTTLS 가 없으면 비밀번호를 보내기 전에 멈춤", async () => {
    const seen: string[] = []
    const srv = net.createServer((s) => {
      s.on("error", () => {})
      s.write("220 hi\r\n")
      s.on("data", (d) => { for (const l of String(d).split("\r\n").filter(Boolean)) { seen.push(l.split(" ")[0]); s.write(/^EHLO/.test(l) ? "250-x\r\n250 AUTH PLAIN\r\n" : /^AUTH/.test(l) ? "235 ok\r\n" : /^DATA/.test(l) ? "354 go\r\n" : l === "." || /^(MAIL|RCPT)/.test(l) ? "250 ok\r\n" : /^QUIT/.test(l) ? "221 bye\r\n" : "") } })
    })
    const port = await listen(srv)
    const c: SmtpConfig = { host: EXT, port, user: "u", password: "p", from: "a@b.c", fromName: "x", useTLS: false, useSTARTTLS: true, skipVerify: false } as any
    set(true)
    await expect(sendMail(c, ["d@e.f"], "s", "h", "t")).rejects.toThrow(/국가용 모드/)
    expect(seen).toEqual(["EHLO"])
    set(false)
    await sendMail(c, ["d@e.f"], "s", "h", "t")
    expect(seen).toContain("AUTH")
    srv.close()
  })
  it("SNMP v2c 는 패킷을 보내지 않음", async () => {
    let n = 0
    const u = dgram.createSocket("udp4").on("message", () => n++)
    await new Promise<void>((r) => u.bind(0, "0.0.0.0", r))
    const t = { host: EXT, port: u.address().port, community: "public", timeoutMs: 100, retries: 0 }
    set(true)
    await expect(snmpGet(t, ["1.3.6.1"])).rejects.toThrow(/국가용 모드/)
    set(false)
    await expect(snmpGet(t, ["1.3.6.1"])).rejects.toThrow()
    expect(n).toBe(1)
    u.close()
  })
  it("DNS 갱신 서명의 hmac-sha1", () => {
    const rfc = createRfc2136Provider as (c: Record<string, string>) => unknown
    const c = (keyAlgorithm: string) => ({ server: "ns.test", keyName: "k", keyAlgorithm, keySecret: "c2VjcmV0" })
    expect(() => rfc(c("hmac-sha1"))).not.toThrow()
    set(true)
    expect(() => rfc(c("hmac-sha1"))).toThrow(/national mode/)
    expect(() => rfc(c("hmac-sha256"))).not.toThrow()
  })
  it("경보 묶기 지문은 SHA-256", () => {
    const a = { source: "s", metric: "m" }
    expect(generateFingerprint(a)).toHaveLength(32)
    set(true)
    expect(generateFingerprint(a)).toBe(crypto.createHash("sha256").update("s||||m").digest("hex"))
  })
})

it("켜기 전 점검: 막힐 것을 모두 보여 줌", async () => {
  db.plain = [{ kind: "webhook", target: "hook.test", label: "알림" }]
  db.ldap = { enabled: true, url: "ldap://dir.test" }
  db.connections = [{ name: "xo", baseUrl: "http://xo.test" }, { name: "pve", baseUrl: "https://pve.test:8006" }]
  db.pins = [pin({ label: "ok" }), pin({ host: "a", source: "auto", confirmed_at: null }), pin({ host: "b", not_after: new Date(0) })]
  db.settings = {
    syslog_destinations: { destinations: [{ name: "siem", host: "s", port: 514, transport: "udp", enabled: true }, { name: "off", host: "s", port: 1, transport: "udp", enabled: false }] },
    moavi_logfwd: { c1: { mode: "forwarder", nodes: { n1: { state: "installed", version: "2" }, n2: { state: "installed", version: "3" } } } },
    moavi_ups: { devices: [{ id: "1" }] },
  }
  const f = await nationalPreflight()
  expect(f.map((x) => x.kind).sort()).toEqual(["cert", "cert", "connection", "ldap", "logfwd", "syslog", "ups", "webhook"])
  expect(f.find((x) => x.kind === "logfwd")!.name).toContain("n1")
})
