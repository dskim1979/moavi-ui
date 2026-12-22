// 국가용 ③ 공용 TLS 상대 인증 — 실제 TLS 서버(자체 서명)로 받아들이기·거부·자동 고정 확인
import https from "node:https"
import type { AddressInfo } from "node:net"

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"

const db = vi.hoisted(() => ({
  pins: new Map<string, any>(),
  cas: [] as string[],
  autopin: new Set<string>(),
  audits: [] as any[],
}))

vi.mock("@/lib/db/prisma", () => ({
  prisma: {
    setting: { findUnique: async () => null },
    $executeRawUnsafe: async (sql: string, ...a: any[]) => {
      if (/INSERT INTO moavi_tls_pins \(host, port, fingerprint/.test(sql)) {
        const [host, port, fingerprint, spki, cert_pem, subject, issuer, not_after, source, connection_id, label, confirmed_by] = a
        db.pins.set(`${host}:${port}`, { host, port, fingerprint, spki, cert_pem, subject, issuer, not_after, source, connection_id, label, confirmed_by, confirmed_at: confirmed_by ? new Date() : null, first_seen_at: new Date() })
      } else if (/INSERT INTO moavi_tls_pins \(host, port, connection_id/.test(sql)) {
        const [host, port, connection_id, label, pf, pem] = a
        const cur = db.pins.get(`${host}:${port}`) ?? { host, port, first_seen_at: new Date() }
        db.pins.set(`${host}:${port}`, { ...cur, connection_id: cur.connection_id ?? connection_id, label: cur.label ?? label, pending_fingerprint: pf, pending_cert_pem: pem, pending_seen_at: new Date() })
      } else if (/DELETE FROM moavi_tls_autopin/.test(sql)) {
        for (const k of a) db.autopin.delete(k)
      }
      return 1
    },
    $queryRawUnsafe: async (sql: string) => {
      if (/FROM moavi_tls_state/.test(sql)) return [{ value: "done" }]
      if (/FROM moavi_tls_pins/.test(sql)) return [...db.pins.values()]
      if (/FROM moavi_tls_cas/.test(sql)) return db.cas.map((pem) => ({ pem }))
      if (/FROM moavi_tls_autopin/.test(sql)) return [...db.autopin].map((connection_id) => ({ connection_id }))
      return []
    },
  },
}))
vi.mock("@/lib/audit", () => ({ audit: async (e: any) => { db.audits.push(e); return "id" } }))

import { generateSelfSigned } from "@/lib/tls/selfSigned"
import { Agent, request } from "undici"

import {
  certInfoFromPem, confirmPin, connectVerified, decide, expiredUnreviewed, invalidateTlsCache, tlsTrustAlerts, normalizeFingerprint, probeCertificate, tlsOptionsFor, TlsTrustError, trustedConnector,
} from "./trust"

let server: https.Server
let port = 0
let certPem = ""

beforeAll(async () => {
  const c = await generateSelfSigned({ commonName: "pve.test", sanNames: ["127.0.0.1"] })
  certPem = c.certPem
  server = https.createServer({ cert: c.certPem, key: c.keyPem }, (_req, res) => res.end("ok"))
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()))
  port = (server.address() as AddressInfo).port
}, 30_000)
afterAll(() => server?.close())
beforeEach(() => {
  db.pins.clear(); db.cas = []; db.autopin.clear(); db.audits = []
  invalidateTlsCache()
})

async function get(connectionId = "c1") {
  const agent = new Agent({ connect: trustedConnector({ host: "127.0.0.1", port, connectionId, label: "시험 PVE" }) as any, allowH2: false })
  try {
    const r = await request(`https://127.0.0.1:${port}/`, { dispatcher: agent })
    return await r.body.text()
  } finally {
    await agent.close()
  }
}

describe("decide", () => {
  it("CA 로 확인되면 지문과 상관없이 받아들임", () => {
    const raw = Buffer.from(new (require("node:crypto").X509Certificate)(certPem).raw)
    expect(decide({ raw, caVerified: true, pin: "00".repeat(32), autoPin: false })).toEqual({ ok: true, via: "ca" })
  })
  it("지문 정규화", () => {
    expect(normalizeFingerprint("ab".repeat(32))).toBe(Array(32).fill("AB").join(":"))
    expect(normalizeFingerprint("xyz")).toBeNull()
  })
})

describe("실제 TLS 서버", () => {
  it("고정 지문도 CA 도 없으면 거부하고 승인 대기·감사를 남김", async () => {
    await expect(get()).rejects.toThrow(/신뢰할 수 없습니다/)
    const pin = db.pins.get(`127.0.0.1:${port}`)
    expect(pin.pending_fingerprint).toBe(certInfoFromPem(certPem).fingerprint)
    expect(pin.fingerprint).toBeUndefined()
    expect(db.audits.map((a) => a.action)).toContain("tls_peer_rejected")
  })

  it("예전 검증 끄기 연결은 처음 본 인증서로 자동 고정하고 그 뒤 같은 인증서만", async () => {
    db.autopin.add("c1")
    expect(await get()).toBe("ok")
    const pin = db.pins.get(`127.0.0.1:${port}`)
    expect(pin.fingerprint).toBe(certInfoFromPem(certPem).fingerprint)
    expect(pin.source).toBe("auto")
    expect(pin.confirmed_at).toBeNull()
    expect(db.audits.map((a) => a.action)).toContain("tls_pin_auto")
    // 고정된 뒤 다른 인증서면 거부 (자동 고정 목록에 있어도)
    db.pins.set(`127.0.0.1:${port}`, { ...pin, fingerprint: "AA:" + pin.fingerprint.slice(3) })
    invalidateTlsCache()
    await expect(get()).rejects.toThrow(/고정된 인증서와 다릅니다/)
  })

  it("관리자가 확인한 지문으로 고정하면 연결됨, 자동 고정 표시는 지워짐", async () => {
    db.autopin.add("c1")
    const fp = certInfoFromPem(certPem).fingerprint
    await confirmPin({ target: { host: "127.0.0.1", port, connectionId: "c1" }, fingerprint: fp, by: "admin@test" })
    expect(db.autopin.has("c1")).toBe(false)
    expect(db.pins.get(`127.0.0.1:${port}`).confirmed_by).toBe("admin@test")
    invalidateTlsCache()
    expect(await get()).toBe("ok")
  })

  it("확인한 지문이 서버 인증서와 다르면 고정하지 않음", async () => {
    await expect(confirmPin({ target: { host: "127.0.0.1", port }, fingerprint: "00".repeat(32), by: "a" })).rejects.toThrow(/다릅니다/)
    expect(db.pins.size).toBe(0)
  })

  it("등록한 CA(여기서는 자체 서명 인증서 자체)로 확인되면 지문 없이 연결", async () => {
    db.cas = [certPem]
    expect(await get()).toBe("ok")
    expect(db.pins.size).toBe(0)
  })

  it("CA 묶음은 한 번만 풀어 다시 쓰고, CA 를 등록·삭제하면 바로 반영", async () => {
    const t = { host: "127.0.0.1", port }
    const ctx = async () => (await tlsOptionsFor(t)).secureContext
    const before = await ctx()
    expect(before).toBeTruthy()
    expect(await ctx()).toBe(before)

    db.cas.push(certPem)
    invalidateTlsCache()
    expect(await ctx()).not.toBe(before)
    ;(await connectVerified(t)).destroy()

    db.cas.length = 0
    invalidateTlsCache()
    expect(await ctx()).toBe(before)
    await expect(connectVerified(t)).rejects.toBeInstanceOf(TlsTrustError)
  })

  it("인증서 읽기 — 지문·자체 서명 여부", async () => {
    const r = await probeCertificate({ host: "127.0.0.1", port })
    expect(r.caVerified).toBe(false)
    expect(r.cert.selfSigned).toBe(true)
    expect(r.cert.fingerprint).toBe(certInfoFromPem(certPem).fingerprint)
    expect(r.cert.spki).toMatch(/^[A-Za-z0-9+/]+=*$/)
  })

  it("https.request 도 같은 확인 — 거부면 요청을 보내지 않음, 고정되면 연결", async () => {
    const { trustHttpsAgent } = await import("./agents")
    const hget = () => new Promise<string>((resolve, reject) => {
      const req = https.request({ host: "127.0.0.1", port, path: "/", agent: trustHttpsAgent({ connectionId: "h1" }) }, (res) => {
        let b = ""; res.on("data", (d) => (b += d)); res.on("end", () => resolve(b))
      })
      req.on("error", reject); req.end()
    })
    await expect(hget()).rejects.toThrow(/신뢰할 수 없습니다/)
    db.autopin.add(`h:127.0.0.1:${port}`)
    invalidateTlsCache()
    expect(await hget()).toBe("ok")
    expect(db.pins.get(`127.0.0.1:${port}`).source).toBe("auto")
  })

  it("거부 오류는 TlsTrustError", async () => {
    await get().catch((e) => {
      const err = (e as any).cause ?? e
      expect(err instanceof TlsTrustError || /신뢰할 수 없습니다/.test(String(err?.message ?? e))).toBe(true)
    })
  })
})

describe("등록 관문 (gate.ts)", () => {
  it("신뢰 안 된 인증서면 409 TLS_UNTRUSTED 와 인증서 정보, 지문을 확인해 다시 보내면 고정하고 통과", async () => {
    const { connectionTlsGate } = await import("./gate")
    const url = `https://127.0.0.1:${port}`
    const first = await connectionTlsGate({ url, type: "pve", label: "새 PVE" })
    expect(first?.status).toBe(409)
    const body = await first!.json()
    expect(body.code).toBe("TLS_UNTRUSTED")
    expect(body.tls.fingerprint).toBe(certInfoFromPem(certPem).fingerprint)
    expect(body.tls.pinned).toBeNull()

    const wrong = await connectionTlsGate({ url, type: "pve", fingerprint: "AB".repeat(32) })
    expect(wrong?.status).toBe(409)
    expect(db.pins.size).toBe(0)

    expect(await connectionTlsGate({ url, type: "pve", fingerprint: body.tls.fingerprint, label: "새 PVE" })).toBeNull()
    expect(db.pins.get(`127.0.0.1:${port}`)?.fingerprint).toBe(body.tls.fingerprint)
    expect(db.audits.some((a) => a.action === "tls_pin_confirm")).toBe(true)
    // 고정한 뒤에는 묻지 않음
    expect(await connectionTlsGate({ url, type: "pve" })).toBeNull()
  })
  it("http 주소는 막지 않음(경고만 기록), 읽을 수 없는 서버도 관문에서 막지 않음 (원래 등록 검사가 처리)", async () => {
    const { connectionTlsGate } = await import("./gate")
    expect(await connectionTlsGate({ url: "http://127.0.0.1:1", type: "xcpng" })).toBeNull()
    expect(await connectionTlsGate({ url: "https://127.0.0.1:1", type: "pve" })).toBeNull()
  })
})

describe("만료된 고정 인증서 (국가용 1.1.3)", () => {
  const FP = Array(32).fill("AA").join(":")
  const row = (over: any = {}) => ({ host: "pve", port: 8006, fingerprint: FP, label: "PVE", not_after: new Date("2026-01-01"), confirmed_at: new Date("2025-06-01"), first_seen_at: new Date("2025-06-01"), ...over })

  it("만료된 뒤 다시 확인하지 않았으면 알림, 다시 확인했거나 유효하면 없음", async () => {
    db.pins.set("pve:8006", row())
    const [a] = await tlsTrustAlerts()
    expect(a).toMatchObject({ severity: "warn", metric: `expired:pve:8006:${FP}` })
    expect(a.message).toMatch(/만료/)
    db.pins.set("pve:8006", row({ confirmed_at: new Date("2026-02-01") }))
    expect(await tlsTrustAlerts()).toEqual([])
    db.pins.set("pve:8006", row({ not_after: new Date("2999-01-01") }))
    expect(await tlsTrustAlerts()).toEqual([])
  })

  it("연결은 끊지 않음: 만료돼도 지문이 같으면 그대로 연결", async () => {
    const cert = certInfoFromPem(certPem)
    db.pins.set(`127.0.0.1:${port}`, row({ host: "127.0.0.1", port, fingerprint: cert.fingerprint }))
    expect(expiredUnreviewed({ fingerprint: cert.fingerprint, notAfter: new Date("2026-01-01"), confirmedAt: null })).toBe(true)
    expect(await get()).toBe("ok")
  })
})
