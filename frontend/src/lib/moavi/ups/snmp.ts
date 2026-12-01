// MOAVI — 최소 SNMP v2c 클라이언트 (UPS 조회용, 외부 라이브러리 없음)
//  GET · GETNEXT(작은 표 걷기)만. 쓰기(SET)는 만들지 않음 — 장비를 바꾸지 않는 조회 전용
//  UDP 161, 커뮤니티 문자열 인증 (v2c). 응답 요청 ID 를 확인하고, 시간 초과면 정해진 횟수만큼 다시 보냄
//  BER 인코딩: SEQUENCE{ version(1=v2c), community, PDU{ request-id, error-status, error-index, varbinds } }
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/ups/ 로 복사합니다. 수정은 moavi/overlay 에서.

import dgram from "dgram"
import crypto from "crypto"

export const TAG = {
  INTEGER: 0x02, OCTET: 0x04, NULL: 0x05, OID: 0x06, SEQUENCE: 0x30,
  IPADDR: 0x40, COUNTER32: 0x41, GAUGE32: 0x42, TIMETICKS: 0x43, OPAQUE: 0x44, COUNTER64: 0x46,
  NO_SUCH_OBJECT: 0x80, NO_SUCH_INSTANCE: 0x81, END_OF_MIB: 0x82,
  GET: 0xa0, GETNEXT: 0xa1, RESPONSE: 0xa2,
} as const

export type Varbind = { oid: string; type: number; value: number | string | null }
export type SnmpTarget = { host: string; port?: number; community: string; timeoutMs?: number; retries?: number }

// ---------- BER 인코딩 ----------
function encLen(n: number): Buffer {
  if (n < 0x80) return Buffer.from([n])
  const bytes: number[] = []
  while (n > 0) { bytes.unshift(n & 0xff); n >>= 8 }
  return Buffer.from([0x80 | bytes.length, ...bytes])
}
const tlv = (tag: number, body: Buffer) => Buffer.concat([Buffer.from([tag]), encLen(body.length), body])

function encInt(n: number): Buffer {
  const bytes: number[] = []
  let v = n
  do { bytes.unshift(v & 0xff); v = Math.floor(v / 256) } while (v !== 0 && v !== -1)
  // 부호 비트 보정 (양수인데 맨 앞 비트가 1이면 0x00 을, 음수인데 0이면 0xff 를 앞에)
  if (n >= 0 && bytes[0] & 0x80) bytes.unshift(0)
  if (n < 0 && !(bytes[0] & 0x80)) bytes.unshift(0xff)
  return tlv(TAG.INTEGER, Buffer.from(bytes))
}

function encOid(oid: string): Buffer {
  const arcs = oid.replace(/^\./, "").split(".").map(Number)
  if (arcs.length < 2 || arcs.some(a => !Number.isInteger(a) || a < 0)) throw new Error(`Invalid OID ${oid}`)
  const out: number[] = [arcs[0] * 40 + arcs[1]]
  for (const a of arcs.slice(2)) {
    const part: number[] = [a & 0x7f]
    let v = Math.floor(a / 128)
    while (v > 0) { part.unshift((v & 0x7f) | 0x80); v = Math.floor(v / 128) }
    out.push(...part)
  }
  return tlv(TAG.OID, Buffer.from(out))
}

/** 요청 메시지 (값 자리는 NULL) */
export function encodeRequest(pdu: number, community: string, requestId: number, oids: string[]): Buffer {
  const vbs = Buffer.concat(oids.map(o => tlv(TAG.SEQUENCE, Buffer.concat([encOid(o), tlv(TAG.NULL, Buffer.alloc(0))]))))
  const body = Buffer.concat([encInt(requestId), encInt(0), encInt(0), tlv(TAG.SEQUENCE, vbs)])
  return tlv(TAG.SEQUENCE, Buffer.concat([encInt(1), tlv(TAG.OCTET, Buffer.from(community, "utf8")), tlv(pdu, body)]))
}

/** 시험용 응답 메시지 (값까지) — 테스트의 가짜 장비가 씀 */
export function encodeResponse(community: string, requestId: number, vbs: Varbind[], errorStatus = 0): Buffer {
  const val = (v: Varbind): Buffer => {
    if (v.type === TAG.INTEGER) return encInt(Number(v.value))
    if (v.type === TAG.OCTET) return tlv(TAG.OCTET, Buffer.from(String(v.value ?? ""), "utf8"))
    if (v.type === TAG.OID) return encOid(String(v.value))
    if (v.type === TAG.COUNTER32 || v.type === TAG.GAUGE32 || v.type === TAG.TIMETICKS) {
      const b = encInt(Number(v.value)).subarray(2)
      return tlv(v.type, b)
    }
    return tlv(v.type, Buffer.alloc(0))
  }
  const vbsBuf = Buffer.concat(vbs.map(v => tlv(TAG.SEQUENCE, Buffer.concat([encOid(v.oid), val(v)]))))
  const body = Buffer.concat([encInt(requestId), encInt(errorStatus), encInt(0), tlv(TAG.SEQUENCE, vbsBuf)])
  return tlv(TAG.SEQUENCE, Buffer.concat([encInt(1), tlv(TAG.OCTET, Buffer.from(community, "utf8")), tlv(TAG.RESPONSE, body)]))
}

// ---------- BER 해석 ----------
type Node = { tag: number; start: number; end: number }

function readTlv(buf: Buffer, off: number): Node {
  if (off + 2 > buf.length) throw new Error("Truncated SNMP message")
  const tag = buf[off]
  let len = buf[off + 1]
  let p = off + 2
  if (len & 0x80) {
    const n = len & 0x7f
    if (n < 1 || n > 4 || p + n > buf.length) throw new Error("Bad SNMP length")
    len = 0
    for (let i = 0; i < n; i++) len = len * 256 + buf[p + i]
    p += n
  }
  if (p + len > buf.length) throw new Error("Truncated SNMP message")
  return { tag, start: p, end: p + len }
}

function children(buf: Buffer, n: Node): Node[] {
  const out: Node[] = []
  for (let p = n.start; p < n.end;) { const c = readTlv(buf, p); out.push(c); p = c.end }
  return out
}

function decInt(buf: Buffer, n: Node, signed: boolean): number {
  let v = 0
  for (let i = n.start; i < n.end; i++) v = v * 256 + buf[i]
  const bits = (n.end - n.start) * 8
  if (signed && n.end > n.start && buf[n.start] & 0x80) v -= 2 ** bits
  return v
}

function decOid(buf: Buffer, n: Node): string {
  const b = buf.subarray(n.start, n.end)
  if (!b.length) return ""
  const arcs = [Math.floor(b[0] / 40), b[0] % 40]
  let v = 0
  for (let i = 1; i < b.length; i++) {
    v = v * 128 + (b[i] & 0x7f)
    if (!(b[i] & 0x80)) { arcs.push(v); v = 0 }
  }
  return arcs.join(".")
}

/** 응답(또는 요청) 해석 — 테스트의 가짜 장비도 요청을 읽는 데 씀 */
export function decodeMessage(buf: Buffer): { community: string; pdu: number; requestId: number; errorStatus: number; varbinds: Varbind[] } {
  const msg = readTlv(buf, 0)
  if (msg.tag !== TAG.SEQUENCE) throw new Error("Not an SNMP message")
  const [ver, comm, pdu] = children(buf, msg)
  if (!ver || !comm || !pdu) throw new Error("Not an SNMP message")
  const [rid, es, , vbl] = children(buf, pdu)
  const varbinds: Varbind[] = children(buf, vbl).map(vb => {
    const [o, v] = children(buf, vb)
    const oid = decOid(buf, o)
    switch (v.tag) {
      case TAG.INTEGER: return { oid, type: v.tag, value: decInt(buf, v, true) }
      case TAG.COUNTER32: case TAG.GAUGE32: case TAG.TIMETICKS: case TAG.COUNTER64: return { oid, type: v.tag, value: decInt(buf, v, false) }
      case TAG.OCTET: return { oid, type: v.tag, value: buf.subarray(v.start, v.end).toString("utf8").replace(/\0+$/, "") }
      case TAG.OID: return { oid, type: v.tag, value: decOid(buf, v) }
      case TAG.IPADDR: return { oid, type: v.tag, value: [...buf.subarray(v.start, v.end)].join(".") }
      default: return { oid, type: v.tag, value: null } // NULL · noSuchObject · noSuchInstance · endOfMibView
    }
  })
  return { community: buf.subarray(comm.start, comm.end).toString("utf8"), pdu: pdu.tag, requestId: decInt(buf, rid, true), errorStatus: decInt(buf, es, true), varbinds }
}

// ---------- 전송 ----------
const ERR = ["noError", "tooBig", "noSuchName", "badValue", "readOnly", "genErr"]

async function request(t: SnmpTarget, pdu: number, oids: string[]): Promise<Varbind[]> {
  const timeoutMs = t.timeoutMs ?? 3000
  const tries = 1 + Math.max(0, t.retries ?? 1)
  const family = t.host.includes(":") ? "udp6" : "udp4"
  for (let attempt = 0; attempt < tries; attempt++) {
    const requestId = crypto.randomInt(1, 0x7fffffff)
    const msg = encodeRequest(pdu, t.community, requestId, oids)
    const res = await new Promise<Varbind[] | "timeout">((resolve, reject) => {
      const sock = dgram.createSocket(family)
      const done = (fn: () => void) => { clearTimeout(timer); sock.close(); fn() }
      const timer = setTimeout(() => done(() => resolve("timeout")), timeoutMs)
      sock.on("error", e => done(() => reject(e)))
      sock.on("message", buf => {
        let m
        try { m = decodeMessage(buf) } catch { return } // 다른 패킷은 무시
        if (m.requestId !== requestId || m.pdu !== TAG.RESPONSE) return
        if (m.errorStatus) return done(() => reject(new Error(`SNMP error ${ERR[m.errorStatus] || m.errorStatus}`)))
        done(() => resolve(m.varbinds))
      })
      sock.send(msg, t.port || 161, t.host, e => { if (e) done(() => reject(e)) })
    })
    if (res !== "timeout") return res
  }
  const e: any = new Error("SNMP timeout")
  e.code = "SNMP_TIMEOUT"
  throw e
}

/** 여러 OID 를 한 번에 (없는 값은 value null) */
export async function snmpGet(t: SnmpTarget, oids: string[]): Promise<Map<string, Varbind>> {
  const out = new Map<string, Varbind>()
  for (let i = 0; i < oids.length; i += 20) { // 한 요청에 너무 많이 넣지 않음
    for (const vb of await request(t, TAG.GET, oids.slice(i, i + 20))) out.set(vb.oid, vb)
  }
  return out
}

/** 표 걷기 — base 아래 값만 (최대 max 개) */
export async function snmpWalk(t: SnmpTarget, base: string, max = 64): Promise<Varbind[]> {
  const out: Varbind[] = []
  const prefix = base.replace(/^\./, "") + "."
  let cur = base.replace(/^\./, "")
  for (let i = 0; i < max; i++) {
    const [vb] = await request(t, TAG.GETNEXT, [cur])
    if (!vb || vb.type === TAG.END_OF_MIB || !vb.oid.startsWith(prefix)) break
    out.push(vb)
    cur = vb.oid
  }
  return out
}

/** 값 꺼내기 도우미 */
export const numOf = (m: Map<string, Varbind>, oid: string): number | null => {
  const v = m.get(oid.replace(/^\./, ""))?.value
  return typeof v === "number" ? v : null
}
export const strOf = (m: Map<string, Varbind>, oid: string): string => {
  const v = m.get(oid.replace(/^\./, ""))?.value
  return typeof v === "string" ? v.trim() : ""
}
