// MOAVI 쿠버네티스 — API 서버 호출
//  · 등록할 때 받은 CA 로만 확인 (CA 가 없으면 공인 CA). 인증서 확인을 끄는 길은 없음
//  · 내부망 주소는 허용 (클러스터는 보통 사내에 있음). 이 서버 자신(루프백)과 클라우드 메타데이터 주소는 막음
//    — 이름을 풀어 실제로 붙을 주소를 확인하므로 DNS 로 돌아갈 수 없음. 리다이렉트는 따라가지 않음
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

import dns from "node:dns"
import net from "node:net"

import { Agent, request } from "undici"

import type { KubeTarget } from "./kubeconfig"

export class KubeError extends Error {
  constructor(message: string, public status: number, public reason?: string) { super(message) }
}

const V4_BLOCK = new net.BlockList()
V4_BLOCK.addSubnet("127.0.0.0", 8)
V4_BLOCK.addSubnet("169.254.0.0", 16)
V4_BLOCK.addSubnet("0.0.0.0", 8)
V4_BLOCK.addSubnet("224.0.0.0", 3)
V4_BLOCK.addAddress("100.100.100.200")
V4_BLOCK.addAddress("192.0.0.192")
const V6_BLOCK = new net.BlockList()
V6_BLOCK.addAddress("::1", "ipv6")
V6_BLOCK.addAddress("::", "ipv6")
V6_BLOCK.addSubnet("fe80::", 10, "ipv6")
V6_BLOCK.addSubnet("ff00::", 8, "ipv6")
V6_BLOCK.addAddress("fd00:ec2::254", "ipv6")

export function blockedAddress(ip: string): boolean {
  const v = net.isIP(ip)
  if (v === 4) return V4_BLOCK.check(ip)
  if (v !== 6) return true
  const bytes = new URL(`http://[${ip}]`).hostname.slice(1, -1)
  const mapped = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(bytes)
  if (mapped) {
    const [hi, lo] = [parseInt(mapped[1], 16), parseInt(mapped[2], 16)]

    return V4_BLOCK.check(`${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`)
  }

  return V6_BLOCK.check(ip, "ipv6")
}

/** 시험에서만 루프백을 허용 (시험용 서버가 이 컴퓨터에 있음) */
const allowLoopback = () => process.env.NODE_ENV === "test" && process.env.MOAVI_KUBE_TEST_LOOPBACK === "1"

export function guardedLookup(host: string, opts: any, cb: any) {
  dns.lookup(host, { ...opts, all: true }, (err, list: any) => {
    if (err) return cb(err)
    const bad = allowLoopback() ? undefined : list.find((a: any) => blockedAddress(a.address))
    if (bad || !list.length) return cb(new KubeError("This address is not allowed for a cluster", 400, "BlockedAddress"))

    return opts?.all ? cb(null, list) : cb(null, list[0].address, list[0].family)
  })
}

const agents = new Map<string, { agent: Agent; key: string }>()

/** 같은 클러스터는 연결을 다시 씀. 접속 정보가 바뀌면 새로 */
function agentFor(id: string, t: KubeTarget): Agent {
  const key = JSON.stringify([t.server, t.ca, t.tlsServerName, t.auth.cert, t.auth.key])
  const hit = agents.get(id)
  if (hit?.key === key) return hit.agent
  void hit?.agent.close().catch(() => undefined)
  const agent = new Agent({
    connections: 16, keepAliveTimeout: 20_000,
    connect: { ca: t.ca, cert: t.auth.cert, key: t.auth.key, rejectUnauthorized: true, servername: t.tlsServerName, timeout: 8000, lookup: guardedLookup } as any,
  })
  agents.set(id, { agent, key })

  return agent
}

export function forgetAgent(id: string) {
  void agents.get(id)?.agent.close().catch(() => undefined)
  agents.delete(id)
}

export const authHeader = (a: KubeTarget["auth"]): Record<string, string> =>
  a.token ? { authorization: `Bearer ${a.token}` } : a.username ? { authorization: `Basic ${Buffer.from(`${a.username}:${a.password}`).toString("base64")}` } : {}

/** 이 주소로 붙어도 되는지 (IP 로 적은 서버는 lookup 을 거치지 않으므로 먼저 봄) */
export function assertServerAllowed(server: string) {
  const host = new URL(server).hostname.replace(/^\[|\]$/g, "")
  if (net.isIP(host) && blockedAddress(host) && !allowLoopback()) throw new KubeError("This address is not allowed for a cluster", 400, "BlockedAddress")
}

export interface KubeRequest { method?: string; body?: unknown; contentType?: string; accept?: string; timeoutMs?: number; maxBytes?: number; raw?: boolean; signal?: AbortSignal; onWarning?: (w: string[]) => void }
export interface Kube { id: string; target: KubeTarget }

const CODES: Record<string, string> = { ECONNREFUSED: "refused", ENOTFOUND: "dns", EAI_AGAIN: "dns", UND_ERR_CONNECT_TIMEOUT: "timeout", UND_ERR_HEADERS_TIMEOUT: "timeout", UND_ERR_BODY_TIMEOUT: "timeout" }

/** 쿠버네티스가 Warning 헤더로 보내는 경고 (예: 파드 보안 기준 위반). '299 - "글"' 에서 글만 */
export function warningsOf(h: string | string[] | undefined): string[] {
  return (Array.isArray(h) ? h : h ? [h] : []).flatMap(x => [...x.matchAll(/\d{3} \S+ "((?:[^"\\]|\\.)*)"/g)].map(m => m[1].replace(/\\(.)/g, "$1"))).slice(0, 20)
}

export async function kube<T = any>(k: Kube, path: string, o: KubeRequest = {}): Promise<T> {
  if (!path.startsWith("/") || path.includes("..") || path.startsWith("//")) throw new KubeError("Invalid path", 400)
  assertServerAllowed(k.target.server)
  const max = o.maxBytes ?? 32 * 1024 * 1024
  const timeout = o.timeoutMs ?? 15_000
  const body = o.body === undefined ? undefined : typeof o.body === "string" ? o.body : JSON.stringify(o.body)
  let res
  let out = ""
  try {
    res = await request(`${k.target.server}${path}`, {
      method: (o.method ?? "GET") as any, dispatcher: agentFor(k.id, k.target), headersTimeout: timeout, bodyTimeout: timeout, signal: o.signal, body,
      headers: { accept: o.accept ?? (o.raw ? "*/*" : "application/json"), "user-agent": "moavi", ...authHeader(k.target.auth), ...(body === undefined ? {} : { "content-type": o.contentType ?? "application/json" }) },
    })
    const dec = new TextDecoder()
    let size = 0
    for await (const chunk of res.body) {
      size += chunk.length
      if (size > max) {
        if (o.raw) break
        throw new KubeError("The answer of the cluster is too large: narrow it to a namespace", 413, "TooLarge")
      }
      out += dec.decode(chunk, { stream: true })
    }
    out += dec.decode()
  } catch (e: any) {
    if (e instanceof KubeError) throw e
    if (e?.cause instanceof KubeError) throw e.cause
    const code = String(e?.code || e?.cause?.code || "")
    const kind = CODES[code] ?? (/CERT|SIGNED|TLS|SSL|ALTNAME/.test(code) ? "certificate" : "unreachable")
    throw new KubeError(`Cannot reach the cluster (${code || String(e?.message || e).slice(0, 120)})`, 502, kind)
  }
  if (o.onWarning) { const w = warningsOf(res.headers.warning as any); if (w.length) o.onWarning(w) }
  if (res.statusCode >= 300) {
    let msg = ""
    let reason = ""
    try {
      const j = JSON.parse(out)
      msg = String(j?.message || "")
      reason = String(j?.reason || "")
    } catch {
      // 쿠버네티스 Status 가 아님 (앞단 프록시의 오류 화면 등)
    }
    throw new KubeError(msg || `The cluster answered ${res.statusCode}`, res.statusCode === 401 ? 424 : res.statusCode, reason || undefined)
  }
  if (o.raw) return out as T
  if (!out) return null as T
  try {
    return JSON.parse(out)
  } catch {
    throw new KubeError("The server did not answer like a Kubernetes API", 502, "NotKubernetes")
  }
}

/** 큰 목록은 나눠 받음 (limit/continue). 최대 max 개 */
export async function kubeList(k: Kube, path: string, max = 5000, o: KubeRequest = {}): Promise<{ items: any[]; truncated: boolean }> {
  const items: any[] = []
  let cont = ""
  do {
    const page = await kube<any>(k, `${path}${path.includes("?") ? "&" : "?"}limit=500${cont ? `&continue=${encodeURIComponent(cont)}` : ""}`, o)
    items.push(...(page?.items ?? []))
    cont = page?.metadata?.continue || ""
  } while (cont && items.length < max)

  return { items, truncated: !!cont }
}
