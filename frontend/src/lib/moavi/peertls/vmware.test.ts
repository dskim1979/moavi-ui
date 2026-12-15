// 국가용 ③ — 노드 도구(curl·VDDK)에 넘길 인증서 확인: vCenter 가 알려 주는 호스트 지문, 등록 주소의 고정 인증서
import https from "node:https"
import type { AddressInfo } from "node:net"
import { X509Certificate } from "node:crypto"

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"

const db = vi.hoisted(() => ({ pins: new Map<string, any>(), soapThumb: "" }))
vi.mock("@/lib/db/prisma", () => ({
  prisma: {
    setting: { findUnique: async () => null },
    $executeRawUnsafe: async (sql: string, ...a: any[]) => {
      if (/INSERT INTO moavi_tls_pins \(host, port, connection_id/.test(sql)) {
        const [host, port, connection_id, label, pf, pem] = a
        db.pins.set(`${host}:${port}`, { ...(db.pins.get(`${host}:${port}`) ?? { host, port, first_seen_at: new Date() }), connection_id, label, pending_fingerprint: pf, pending_cert_pem: pem, pending_seen_at: new Date() })
      }
      return 1
    },
    $queryRawUnsafe: async (sql: string) => {
      if (/FROM moavi_tls_state/.test(sql)) return [{ value: "done" }]
      if (/FROM moavi_tls_pins/.test(sql)) return [...db.pins.values()]
      return []
    },
  },
}))
vi.mock("@/lib/audit", () => ({ audit: async () => "id" }))
vi.mock("@/lib/vmware/soap", () => ({
  decodeXmlText: (s: string) => s,
  soapRequest: async (_u: string, body: string) => ({
    text: /runtime\.host/.test(body)
      ? "<returnval><propSet><name>runtime.host</name><val type=\"HostSystem\">host-12</val></propSet></returnval>"
      : `<returnval><propSet><name>summary.config.sslThumbprint</name><val xsi:type="xsd:string">${db.soapThumb}</val></propSet></returnval>`,
  }),
}))

import { generateSelfSigned } from "@/lib/tls/selfSigned"

import { invalidateTlsCache } from "./trust"
import { assertVddkThumbprint, curlTrustLines, trustedPeerCert } from "./vmware"

let server: https.Server
let port = 0
let x: X509Certificate
const session: any = { baseUrl: "https://vcenter.test", cookie: "c", propertyCollector: "pc", insecureTLS: false }

beforeAll(async () => {
  const c = await generateSelfSigned({ commonName: "esxi.test", sanNames: ["127.0.0.1"] })
  x = new X509Certificate(c.certPem)
  server = https.createServer({ cert: c.certPem, key: c.keyPem }, (_q, r) => r.end("ok"))
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()))
  port = (server.address() as AddressInfo).port
}, 30_000)
afterAll(() => server?.close())
beforeEach(() => { db.pins.clear(); db.soapThumb = ""; invalidateTlsCache() })

describe("trustedPeerCert", () => {
  it("vCenter 가 알려 준 그 VM 호스트의 SHA-1 지문과 같으면 받아들이고 curl 공개키 고정 줄을 만듦", async () => {
    db.soapThumb = x.fingerprint
    const cert = await trustedPeerCert({ host: "127.0.0.1", port, session, vmMor: "vm-1" })
    expect(cert.fingerprint).toBe(x.fingerprint256)
    const lines = await curlTrustLines(`https://127.0.0.1:${port}/nfc/disk-0.vmdk`, { session, vmMor: "vm-1" })
    expect(lines[0]).toBe("insecure")
    expect(lines[1]).toBe(`pinnedpubkey = "sha256//${cert.spki}"`)
  })
  it("vCenter 지문이 다르고 고정도 없으면 거부 (승인 대기로 남음)", async () => {
    db.soapThumb = "AB".repeat(20)
    await expect(trustedPeerCert({ host: "127.0.0.1", port, session, vmMor: "vm-1" })).rejects.toThrow()
    expect(db.pins.get(`127.0.0.1:${port}`)?.pending_fingerprint).toBe(x.fingerprint256)
  })
  it("VDDK: 노드가 읽은 지문이 확인한 인증서와 다르면 멈춤, 같으면 통과", async () => {
    db.soapThumb = x.fingerprint
    await expect(assertVddkThumbprint({ host: "127.0.0.1", port, thumbprint: x.fingerprint, session, vmMor: "vm-1" })).resolves.toBeUndefined()
    await expect(assertVddkThumbprint({ host: "127.0.0.1", port, thumbprint: "CD".repeat(20), session, vmMor: "vm-1" })).rejects.toThrow(/다릅니다/)
  })
})
