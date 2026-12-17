// MOAVI 쿠버네티스 앱 설치 — 차트 가져오기: 저장소(index.yaml), OCI 레지스트리, 올린 파일
//  helm 이 아니라 MOAVI 가 직접 받음: https 만, 이 서버 자신과 메타데이터 주소는 막고, 저장소가 적은 해시와 맞아야 함
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { createHash } from "node:crypto"

import yaml from "js-yaml"
import { Agent, request } from "undici"
import { z } from "zod"

import { assertServerAllowed, guardedLookup } from "../client"
import { byVersion } from "./version"

export class HelmError extends Error {
  constructor(public code: string, message?: string) { super(message ?? code) }
}

export const MAX_CHART = 5 * 1024 * 1024
const chartName = z.string().max(200).regex(/^[a-zA-Z0-9]([-a-zA-Z0-9._]*[a-zA-Z0-9])?$/)
export const VERSION = /^v?\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?(\+[0-9A-Za-z.-]+)?$/
const version = z.string().max(120).regex(VERSION)
const repoUrl = z.string().max(500).regex(/^https:\/\/[^\s?#@]+$/)
const ociUrl = z.string().max(500).regex(/^oci:\/\/[a-z0-9][a-z0-9.:-]*(\/[a-z0-9]+([._-]+[a-z0-9]+)*)+$/)
export const chartRef = z.discriminatedUnion("from", [
  z.object({ from: z.literal("repo"), url: repoUrl, chart: chartName, version }),
  z.object({ from: z.literal("oci"), url: ociUrl, version }),
  z.object({ from: z.literal("file"), data: z.string().max(Math.ceil(MAX_CHART / 3) * 4).regex(/^[A-Za-z0-9+/]+={0,2}$/) }),
])
export type ChartRef = z.infer<typeof chartRef>
export const chartSource = z.union([z.object({ url: repoUrl, chart: chartName.optional() }), z.object({ url: ociUrl })])

/** 저장한 계정 (repos.ts). ca: 사내 인증 기관 */
export interface Login { id: string; username: string; password: string; ca?: string }
const basic = (l?: Login): Record<string, string> => (l?.username || l?.password ? { authorization: `Basic ${Buffer.from(`${l.username}:${l.password}`).toString("base64")}` } : {})

const agent = new Agent({ connect: { timeout: 10_000, lookup: guardedLookup } as any, connections: 8 })
const agents = new Map<string, Agent>()
function agentFor(ca?: string): Agent {
  if (!ca) return agent
  const key = sha(Buffer.from(ca))
  let a = agents.get(key)
  if (!a) {
    agents.set(key, a = new Agent({ connect: { timeout: 10_000, lookup: guardedLookup, ca } as any, connections: 8 }))
    if (agents.size > 20) { const old = agents.keys().next().value!; void agents.get(old)!.close(); agents.delete(old) }
  }

  return a
}

/** https 로만. 다른 곳으로 넘기면 따라가되 매번 주소를 다시 확인하고, 다른 서버로는 인증 값을 보내지 않음 */
async function get(url: string, max: number, headers: Record<string, string> = {}, ca?: string): Promise<{ status: number; headers: Record<string, any>; body: Buffer }> {
  let at = new URL(url)
  const home = at.origin
  for (let hop = 0; hop < 6; hop++) {
    if (at.protocol !== "https:") throw new HelmError("https", at.host)
    assertServerAllowed(at.origin)
    let res
    try {
      res = await request(at, { dispatcher: agentFor(at.origin === home ? ca : undefined), headersTimeout: 20_000, bodyTimeout: 60_000, headers: { "user-agent": "moavi", ...headers } })
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        await res.body.dump()
        const next = new URL(String(res.headers.location), at)
        if (next.origin !== at.origin) headers = Object.fromEntries(Object.entries(headers).filter(([k]) => k !== "authorization"))
        at = next
        continue
      }
      const parts: Buffer[] = []
      let n = 0
      for await (const c of res.body) { n += c.length; if (n > max) throw new HelmError("tooLarge", at.host); parts.push(c) }

      return { status: res.statusCode, headers: res.headers, body: Buffer.concat(parts) }
    } catch (e: any) {
      if (e instanceof HelmError) throw e
      throw new HelmError("unreachable", `${at.host}: ${String(e?.code || e?.cause?.code || e?.message || e).slice(0, 120)}`)
    }
  }
  throw new HelmError("unreachable", at.host)
}

const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex")

interface Entry { version: string; appVersion: string; description: string; url: string; digest: string }
type Index = Map<string, Entry[]>

/** 잠깐 기억: 고르고 미리 보고 설치하는 동안 같은 것을 다시 받지 않게 */
class Recent<T> {
  private map = new Map<string, { at: number; v: Promise<T> }>()
  constructor(private size: number) {}
  get(key: string, make: () => Promise<T>): Promise<T> {
    const hit = this.map.get(key)
    if (hit && Date.now() - hit.at < 600_000) return hit.v
    const v = make()
    this.map.delete(key)
    this.map.set(key, { at: Date.now(), v })
    v.catch(() => this.map.delete(key))
    while (this.map.size > this.size) this.map.delete(this.map.keys().next().value!)

    return v
  }
}
const indexes = new Recent<Index>(12)
const charts = new Recent<Buffer>(12)

/** 계정마다 따로 기억: 로그인해서 받은 것을 로그인하지 않은 사람에게 주지 않게 */
const whose = (l?: Login) => (l ? sha(Buffer.from(JSON.stringify([l.id, l.username, l.password, l.ca]))) : "")
const loadIndex = (url: string, l?: Login) => indexes.get(`${whose(l)} ${url}`, async () => {
  const base = url.replace(/\/+$/, "")
  const r = await get(`${base}/index.yaml`, 24 * 1024 * 1024, basic(l), l?.ca)
  if (r.status === 401 || r.status === 403) throw new HelmError(l ? "badLogin" : "login")
  if (r.status !== 200) throw new HelmError("notRepo", `HTTP ${r.status}`)
  let doc: any
  try { doc = yaml.load(r.body.toString("utf8"), { schema: yaml.JSON_SCHEMA }) } catch { throw new HelmError("notRepo") }
  if (!doc?.entries || typeof doc.entries !== "object") throw new HelmError("notRepo")
  const out: Index = new Map()
  for (const [name, list] of Object.entries<any>(doc.entries)) {
    const rows = (Array.isArray(list) ? list : []).filter(e => VERSION.test(String(e?.version)) && e.urls?.[0] && !e.deprecated).map((e): Entry => ({ version: String(e.version), appVersion: String(e.appVersion ?? ""), description: String(e.description ?? "").slice(0, 300), url: String(e.urls[0]), digest: String(e.digest ?? "").replace(/^sha256:/, "") }))
    if (chartName.safeParse(name).success && rows.length) out.set(name, rows.sort((a, b) => byVersion(a.version, b.version)))
  }

  return out
})

// ---------- OCI ----------

const ociParts = (url: string) => { const [, host, path] = /^oci:\/\/([^/]+)\/(.+)$/.exec(url)!; return { api: `https://${host === "docker.io" ? "registry-1.docker.io" : host}/v2/${path}`, path } }

/** 401 이면 레지스트리가 알려 준 곳에서 토큰을 받아 한 번 더 (계정이 없으면 익명으로) */
async function oci(url: string, rest: string, max: number, accept?: string, l?: Login) {
  const refused = l ? "badLogin" : "login"
  const { api, path } = ociParts(url)
  const headers: Record<string, string> = accept ? { accept } : {}
  const first = await get(`${api}${rest}`, max, headers, l?.ca)
  if (first.status !== 401) return first
  const says = String(first.headers["www-authenticate"] ?? "")
  // 토큰 서버가 없는 레지스트리는 계정을 바로 받음
  if (/^basic/i.test(says) && l) {
    const direct = await get(`${api}${rest}`, max, { ...headers, ...basic(l) }, l.ca)
    if (direct.status === 401 || direct.status === 403) throw new HelmError(refused)

    return direct
  }
  const ask = Object.fromEntries([...says.matchAll(/(realm|service|scope)="([^"]*)"/g)].map(m => [m[1], m[2]]))
  if (!ask.realm?.startsWith("https://")) throw new HelmError(refused)
  const u = new URL(ask.realm)
  if (ask.service) u.searchParams.set("service", ask.service)
  u.searchParams.set("scope", ask.scope || `repository:${path}:pull`)
  const t = await get(u.toString(), 256 * 1024, basic(l), l?.ca)
  let token = ""
  try { const j = JSON.parse(t.body.toString("utf8")); token = j.token || j.access_token || "" } catch { /* 아래에서 login 으로 */ }
  if (!token) throw new HelmError(refused)
  const again = await get(`${api}${rest}`, max, { ...headers, authorization: `Bearer ${token}` }, l?.ca)
  if (again.status === 401 || again.status === 403) throw new HelmError(refused)

  return again
}
const json = (r: { status: number; body: Buffer }, missing: string) => {
  if (r.status !== 200) throw new HelmError(missing, `HTTP ${r.status}`)
  try { return JSON.parse(r.body.toString("utf8")) } catch { throw new HelmError(missing) }
}

async function ociChart(url: string, v: string, l?: Login): Promise<Buffer> {
  // OCI 태그에는 '+' 를 쓸 수 없어 helm 이 '_' 로 바꿔 올림
  const m = json(await oci(url, `/manifests/${v.replace("+", "_")}`, 1024 * 1024, "application/vnd.oci.image.manifest.v1+json", l), "noVersion")
  const layer = (m.layers ?? []).find((l: any) => l.mediaType === "application/vnd.cncf.helm.chart.content.v1.tar+gzip")
  if (!/^sha256:[0-9a-f]{64}$/.test(layer?.digest ?? "")) throw new HelmError("notChart")
  const b = await oci(url, `/blobs/${layer.digest}`, MAX_CHART, undefined, l)
  if (b.status !== 200) throw new HelmError("noVersion", `HTTP ${b.status}`)
  if (`sha256:${sha(b.body)}` !== layer.digest) throw new HelmError("digest")

  return b.body
}

// ---------- 바깥에서 쓰는 것 ----------

export interface Listing { charts?: { name: string; version: string; description: string }[]; versions?: { version: string; appVersion: string }[] }

/** 저장소의 차트 목록, 또는 차트 하나의 버전들 */
export async function listing(v: z.infer<typeof chartSource>, l?: Login): Promise<Listing> {
  if (v.url.startsWith("oci://")) {
    const tags: string[] = json(await oci(v.url, "/tags/list?n=1000", 2 * 1024 * 1024, undefined, l), "notRepo").tags ?? []

    return { versions: tags.map(t => t.replace("_", "+")).filter(t => VERSION.test(t)).sort(byVersion).slice(0, 200).map(x => ({ version: x, appVersion: "" })) }
  }
  const index = await loadIndex(v.url, l)
  const chart = "chart" in v ? v.chart : undefined
  if (!chart) return { charts: [...index].map(([name, e]) => ({ name, version: e[0].version, description: e[0].description })).sort((a, b) => a.name.localeCompare(b.name)).slice(0, 2000) }
  const e = index.get(chart)
  if (!e) throw new HelmError("noChart", chart)

  return { versions: e.slice(0, 200).map(x => ({ version: x.version, appVersion: x.appVersion })) }
}

export async function chartFile(ref: ChartRef, l?: Login): Promise<{ data: Buffer; sha: string }> {
  const load = async () => {
    if (ref.from === "oci") return ociChart(ref.url, ref.version, l)
    if (ref.from === "file") return Buffer.from(ref.data, "base64")
    const e = (await loadIndex(ref.url, l)).get(ref.chart)?.find(x => x.version === ref.version)
    if (!e) throw new HelmError("noVersion", `${ref.chart} ${ref.version}`)
    if (e.url.startsWith("oci://")) return ociChart(e.url.replace(/:[^:/]+$/, ""), ref.version)
    const at = new URL(e.url, `${ref.url.replace(/\/+$/, "")}/`)
    // 목록이 다른 서버를 가리키면 계정을 보내지 않음
    const own = at.origin === new URL(ref.url).origin ? l : undefined
    const r = await get(at.toString(), MAX_CHART, basic(own), own?.ca)
    if (r.status === 401 || r.status === 403) throw new HelmError(l ? "badLogin" : "login")
    if (r.status !== 200) throw new HelmError("noVersion", `HTTP ${r.status}`)
    if (e.digest && sha(r.body) !== e.digest) throw new HelmError("digest")

    return r.body
  }
  const data = ref.from === "file" ? await load() : await charts.get(`${whose(l)} ${JSON.stringify(ref)}`, load)
  if (data[0] !== 0x1f || data[1] !== 0x8b) throw new HelmError("notChart")

  return { data, sha: sha(data) }
}

/** 공개된 작은 JSON 하나 (버전 목록) */
export async function fetchJson(url: string): Promise<any> {
  return json(await get(url, 2 * 1024 * 1024), "unreachable")
}
