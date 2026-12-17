// MOAVI 쿠버네티스 앱 설치 — 차트 가져오기: 저장소(index.yaml), OCI 레지스트리, 올린 파일
//  helm 이 아니라 MOAVI 가 직접 받음: https 만, 이 서버 자신과 메타데이터 주소는 막고, 저장소가 적은 해시와 맞아야 함
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { createHash } from "node:crypto"

import yaml from "js-yaml"
import { Agent, request } from "undici"
import { z } from "zod"

import { assertServerAllowed, guardedLookup } from "../client"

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

const agent = new Agent({ connect: { timeout: 10_000, lookup: guardedLookup } as any, connections: 8 })

/** https 로만. 다른 곳으로 넘기면 따라가되 매번 주소를 다시 확인하고, 다른 서버로는 인증 값을 보내지 않음 */
async function get(url: string, max: number, headers: Record<string, string> = {}): Promise<{ status: number; headers: Record<string, any>; body: Buffer }> {
  let at = new URL(url)
  for (let hop = 0; hop < 6; hop++) {
    if (at.protocol !== "https:") throw new HelmError("https", at.host)
    assertServerAllowed(at.origin)
    let res
    try {
      res = await request(at, { dispatcher: agent, headersTimeout: 20_000, bodyTimeout: 60_000, headers: { "user-agent": "moavi", ...headers } })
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

/** 큰 것부터. 앞선 버전(-rc 등)은 같은 번호의 정식 버전보다 뒤 */
export function byVersion(a: string, b: string): number {
  const cut = (v: string) => { const [, core, pre] = /^v?(\d+\.\d+\.\d+)(?:-([^+]+))?/.exec(v) ?? [, "0.0.0", ""]; return { n: core!.split(".").map(Number), pre: pre ?? "" } }
  const [x, y] = [cut(a), cut(b)]
  for (let i = 0; i < 3; i++) if (x.n[i] !== y.n[i]) return y.n[i] - x.n[i]
  if (!x.pre !== !y.pre) return x.pre ? 1 : -1

  return y.pre.localeCompare(x.pre, undefined, { numeric: true })
}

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

const loadIndex = (url: string) => indexes.get(url, async () => {
  const base = url.replace(/\/+$/, "")
  const r = await get(`${base}/index.yaml`, 24 * 1024 * 1024)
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

/** 로그인 없이 받을 수 있는 레지스트리: 401 이면 익명 토큰을 받아 한 번 더 */
async function oci(url: string, rest: string, max: number, accept?: string) {
  const { api, path } = ociParts(url)
  const headers: Record<string, string> = accept ? { accept } : {}
  const first = await get(`${api}${rest}`, max, headers)
  if (first.status !== 401) return first
  const ask = Object.fromEntries([...String(first.headers["www-authenticate"] ?? "").matchAll(/(realm|service|scope)="([^"]*)"/g)].map(m => [m[1], m[2]]))
  if (!ask.realm?.startsWith("https://")) throw new HelmError("login")
  const u = new URL(ask.realm)
  if (ask.service) u.searchParams.set("service", ask.service)
  u.searchParams.set("scope", ask.scope || `repository:${path}:pull`)
  const t = await get(u.toString(), 256 * 1024)
  let token = ""
  try { const j = JSON.parse(t.body.toString("utf8")); token = j.token || j.access_token || "" } catch { /* 아래에서 login 으로 */ }
  if (!token) throw new HelmError("login")
  const again = await get(`${api}${rest}`, max, { ...headers, authorization: `Bearer ${token}` })
  if (again.status === 401 || again.status === 403) throw new HelmError("login")

  return again
}
const json = (r: { status: number; body: Buffer }, missing: string) => {
  if (r.status !== 200) throw new HelmError(missing, `HTTP ${r.status}`)
  try { return JSON.parse(r.body.toString("utf8")) } catch { throw new HelmError(missing) }
}

async function ociChart(url: string, v: string): Promise<Buffer> {
  // OCI 태그에는 '+' 를 쓸 수 없어 helm 이 '_' 로 바꿔 올림
  const m = json(await oci(url, `/manifests/${v.replace("+", "_")}`, 1024 * 1024, "application/vnd.oci.image.manifest.v1+json"), "noVersion")
  const layer = (m.layers ?? []).find((l: any) => l.mediaType === "application/vnd.cncf.helm.chart.content.v1.tar+gzip")
  if (!/^sha256:[0-9a-f]{64}$/.test(layer?.digest ?? "")) throw new HelmError("notChart")
  const b = await oci(url, `/blobs/${layer.digest}`, MAX_CHART)
  if (b.status !== 200) throw new HelmError("noVersion", `HTTP ${b.status}`)
  if (`sha256:${sha(b.body)}` !== layer.digest) throw new HelmError("digest")

  return b.body
}

// ---------- 바깥에서 쓰는 것 ----------

export interface Listing { charts?: { name: string; version: string; description: string }[]; versions?: { version: string; appVersion: string }[] }

/** 저장소의 차트 목록, 또는 차트 하나의 버전들 */
export async function listing(v: z.infer<typeof chartSource>): Promise<Listing> {
  if (v.url.startsWith("oci://")) {
    const tags: string[] = json(await oci(v.url, "/tags/list?n=1000", 2 * 1024 * 1024), "notRepo").tags ?? []

    return { versions: tags.map(t => t.replace("_", "+")).filter(t => VERSION.test(t)).sort(byVersion).slice(0, 60).map(x => ({ version: x, appVersion: "" })) }
  }
  const index = await loadIndex(v.url)
  const chart = "chart" in v ? v.chart : undefined
  if (!chart) return { charts: [...index].map(([name, e]) => ({ name, version: e[0].version, description: e[0].description })).sort((a, b) => a.name.localeCompare(b.name)).slice(0, 2000) }
  const e = index.get(chart)
  if (!e) throw new HelmError("noChart", chart)

  return { versions: e.slice(0, 60).map(x => ({ version: x.version, appVersion: x.appVersion })) }
}

export async function chartFile(ref: ChartRef): Promise<{ data: Buffer; sha: string }> {
  const load = async () => {
    if (ref.from === "oci") return ociChart(ref.url, ref.version)
    if (ref.from === "file") return Buffer.from(ref.data, "base64")
    const e = (await loadIndex(ref.url)).get(ref.chart)?.find(x => x.version === ref.version)
    if (!e) throw new HelmError("noVersion", `${ref.chart} ${ref.version}`)
    if (e.url.startsWith("oci://")) return ociChart(e.url.replace(/:[^:/]+$/, ""), ref.version)
    const r = await get(new URL(e.url, `${ref.url.replace(/\/+$/, "")}/`).toString(), MAX_CHART)
    if (r.status !== 200) throw new HelmError("noVersion", `HTTP ${r.status}`)
    if (e.digest && sha(r.body) !== e.digest) throw new HelmError("digest")

    return r.body
  }
  const data = ref.from === "file" ? await load() : await charts.get(JSON.stringify(ref), load)
  if (data[0] !== 0x1f || data[1] !== 0x8b) throw new HelmError("notChart")

  return { data, sha: sha(data) }
}
