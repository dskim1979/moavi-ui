// MOAVI: 최소 SNMP v2c 클라이언트 — 가짜 장비(UDP)와 실제로 주고받아 확인
import dgram from "dgram"
import { afterEach, describe, expect, it } from "vitest"

import { decodeMessage, encodeRequest, encodeResponse, snmpGet, snmpWalk, TAG, type Varbind } from "./snmp"

const DATA: Record<string, Varbind> = {
  "1.3.6.1.2.1.1.1.0": { oid: "1.3.6.1.2.1.1.1.0", type: TAG.OCTET, value: "APC Web/SNMP Management Card" },
  "1.3.6.1.4.1.318.1.1.1.2.2.1.0": { oid: "1.3.6.1.4.1.318.1.1.1.2.2.1.0", type: TAG.GAUGE32, value: 100 },
  "1.3.6.1.4.1.318.1.1.1.2.2.3.0": { oid: "1.3.6.1.4.1.318.1.1.1.2.2.3.0", type: TAG.TIMETICKS, value: 360000 },
  "1.3.6.1.2.1.33.1.2.7.0": { oid: "1.3.6.1.2.1.33.1.2.7.0", type: TAG.INTEGER, value: -5 },
  "1.3.6.1.2.1.33.1.6.2.1.2.1": { oid: "1.3.6.1.2.1.33.1.6.2.1.2.1", type: TAG.OID, value: "1.3.6.1.2.1.33.1.6.3.2" },
  "1.3.6.1.2.1.33.1.6.2.1.2.2": { oid: "1.3.6.1.2.1.33.1.6.2.1.2.2", type: TAG.OID, value: "1.3.6.1.2.1.33.1.6.3.3" },
}
const cmpOid = (a: string, b: string) => {
  const x = a.split(".").map(Number), y = b.split(".").map(Number)
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? -1) !== (y[i] ?? -1)) return (x[i] ?? -1) - (y[i] ?? -1)
  return 0
}
const ORDER = Object.keys(DATA).sort(cmpOid)

let server: dgram.Socket | null = null
afterEach(() => { server?.close(); server = null })

/** 가짜 장비: community 가 맞으면 GET·GETNEXT 에 답함. drop 이 있으면 처음 몇 개 요청은 버림 (재전송 시험) */
async function fakeAgent(opts: { community?: string; drop?: number } = {}): Promise<number> {
  let dropped = 0
  server = dgram.createSocket("udp4")
  server.on("message", (buf, rinfo) => {
    const m = decodeMessage(buf)
    if (m.community !== (opts.community ?? "public")) return // 틀린 커뮤니티는 답하지 않음 (실제 장비와 같음)
    if (dropped < (opts.drop ?? 0)) { dropped++; return }
    const vbs = m.varbinds.map(vb => {
      if (m.pdu === TAG.GETNEXT) {
        const next = ORDER.find(o => cmpOid(o, vb.oid) > 0)
        return next ? DATA[next] : { oid: vb.oid, type: TAG.END_OF_MIB, value: null }
      }
      return DATA[vb.oid] || { oid: vb.oid, type: TAG.NO_SUCH_OBJECT, value: null }
    })
    server!.send(encodeResponse(m.community, m.requestId, vbs), rinfo.port, rinfo.address)
  })
  await new Promise<void>(r => server!.bind(0, "127.0.0.1", () => r()))
  return (server.address() as any).port
}

describe("BER encoding", () => {
  it("round-trips a request with large OID arcs and the community", () => {
    const m = decodeMessage(encodeRequest(TAG.GET, "s3cr3t", 123456, ["1.3.6.1.4.1.318.1.1.1.2.2.3.0"]))
    expect(m).toMatchObject({ community: "s3cr3t", pdu: TAG.GET, requestId: 123456 })
    expect(m.varbinds[0]).toEqual({ oid: "1.3.6.1.4.1.318.1.1.1.2.2.3.0", type: TAG.NULL, value: null })
  })

  it("decodes negative integers, unsigned gauges and time ticks", () => {
    const m = decodeMessage(encodeResponse("public", 1, [DATA["1.3.6.1.2.1.33.1.2.7.0"], DATA["1.3.6.1.4.1.318.1.1.1.2.2.1.0"], { oid: "1.3.6.1.2.1.1.3.0", type: TAG.TIMETICKS, value: 4294967295 }]))
    expect(m.varbinds.map(v => v.value)).toEqual([-5, 100, 4294967295])
  })
})

describe("snmpGet / snmpWalk over UDP", () => {
  it("reads values and marks missing ones as null", async () => {
    const port = await fakeAgent()
    const r = await snmpGet({ host: "127.0.0.1", port, community: "public" }, ["1.3.6.1.2.1.1.1.0", "1.3.6.1.4.1.318.1.1.1.2.2.3.0", "1.3.6.1.4.1.318.9.9.0"])
    expect(r.get("1.3.6.1.2.1.1.1.0")?.value).toBe("APC Web/SNMP Management Card")
    expect(r.get("1.3.6.1.4.1.318.1.1.1.2.2.3.0")?.value).toBe(360000)
    expect(r.get("1.3.6.1.4.1.318.9.9.0")).toMatchObject({ type: TAG.NO_SUCH_OBJECT, value: null })
  })

  it("retries once after a lost packet", async () => {
    const port = await fakeAgent({ drop: 1 })
    const r = await snmpGet({ host: "127.0.0.1", port, community: "public", timeoutMs: 300, retries: 1 }, ["1.3.6.1.2.1.1.1.0"])
    expect(r.get("1.3.6.1.2.1.1.1.0")?.value).toContain("APC")
  })

  it("times out on a wrong community (devices stay silent)", async () => {
    const port = await fakeAgent({ community: "right" })
    await expect(snmpGet({ host: "127.0.0.1", port, community: "wrong", timeoutMs: 200, retries: 0 }, ["1.3.6.1.2.1.1.1.0"])).rejects.toMatchObject({ code: "SNMP_TIMEOUT" })
  })

  it("walks a table and stops at its end", async () => {
    const port = await fakeAgent()
    const rows = await snmpWalk({ host: "127.0.0.1", port, community: "public" }, "1.3.6.1.2.1.33.1.6.2.1.2")
    expect(rows.map(r => r.value)).toEqual(["1.3.6.1.2.1.33.1.6.3.2", "1.3.6.1.2.1.33.1.6.3.3"])
  })
})
