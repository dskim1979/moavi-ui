// MOAVI 디스크 수명·SMART 수집 — Proxmox 노드 API 로 읽기만 (노드에 아무것도 설치하지 않음)
//  노드마다 disks/list(디스크 목록·Proxmox 수명 값) + 디스크마다 disks/smart(SMART 항목·원문) → smart.ts 로 판단
//  노드별 결과를 15분 보관 (SMART 는 천천히 바뀜 — 화면·하드웨어 감시·인벤토리 디스크 탭이 같은 캐시를 씀)
//  설정(settings 'moavi_disk_monitor', provider 테넌트): 켜기, 주의·위험 기준(남은 수명 %), 모델별 수명 규칙
//  쓰는 곳: lib/moavi/bmc/monitor.ts (kind 'disk' — 대시보드·종·메일), api/v1/moavi/disks, 인벤토리 노드 디스크 탭(disks route 패치)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/disks/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { prisma } from "@/lib/db/prisma"
import { getSetting, setSetting } from "@/lib/db/settings"
import { pveFetch } from "@/lib/proxmox/client"
import { getConnectionById } from "@/lib/connections/getConnection"
import { errText, type Bi } from "@/lib/moavi/i18n"
import { BMC_TENANT } from "@/lib/moavi/bmc/store"

import { DEFAULT_DISK_CONFIG, evaluateDisk, normalizeConfig, type DiskConfig, type DiskView } from "./smart"

export const DISK_CACHE_MS = 15 * 60_000
const CONFIG_KEY = "moavi_disk_monitor"
const SMART_TIMEOUT = 20_000
const DISK_CONCURRENCY = 3

export type NodeDisks = { connId: string; connName: string; node: string; at: number; disks: DiskView[] | null; error: Bi | null }

export async function getDiskConfig(): Promise<DiskConfig> {
  const v = await getSetting<Partial<DiskConfig>>(CONFIG_KEY, BMC_TENANT).catch(() => null)
  return v ? normalizeConfig(v, DEFAULT_DISK_CONFIG) : DEFAULT_DISK_CONFIG
}

export async function saveDiskConfig(input: any): Promise<DiskConfig> {
  const next = normalizeConfig(input, await getDiskConfig())
  await setSetting(CONFIG_KEY, BMC_TENANT, next)
  clearDiskCache() // 규칙·기준이 바뀌면 다시 판단
  return next
}

const g = globalThis as any
const cache: Map<string, NodeDisks> = g.__moaviDiskCache || (g.__moaviDiskCache = new Map())
const inflight: Map<string, Promise<NodeDisks>> = g.__moaviDiskInflight || (g.__moaviDiskInflight = new Map())
export const clearDiskCache = () => cache.clear()

async function mapLimited<T, R>(items: T[], n: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length)
  let i = 0
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) { const k = i++; out[k] = await fn(items[k]) }
  }))
  return out
}

/** Proxmox VE 연결의 켜진 노드 목록 */
export async function listPveNodes(): Promise<{ connId: string; connName: string; node: string }[]> {
  const conns = (await prisma.connection.findMany({ select: { id: true, name: true, type: true } })).filter((c: any) => c.type === "pve")
  const out: { connId: string; connName: string; node: string }[] = []
  for (const c of conns) {
    try {
      const conn = await getConnectionById(c.id)
      const nodes = (await pveFetch<any[]>(conn, "/nodes")) || []
      for (const n of nodes) if (n?.node && n.status !== "offline") out.push({ connId: c.id, connName: c.name, node: String(n.node) })
    } catch {}
  }
  return out
}

async function readNode(connId: string, connName: string, node: string, cfg: DiskConfig): Promise<NodeDisks> {
  const at = Date.now()
  try {
    const conn = await getConnectionById(connId)
    const base = `/nodes/${encodeURIComponent(node)}/disks`
    const list = (await pveFetch<any[]>(conn, `${base}/list?include-partitions=0`, {}, { timeoutMs: SMART_TIMEOUT })) || []
    const disks = list.filter((d: any) => d?.devpath && !/^\/dev\/(nbd|zd|rbd|loop|sr)/.test(d.devpath))
    const views = await mapLimited(disks, DISK_CONCURRENCY, async (d: any) => {
      const smart = await pveFetch<any>(conn, `${base}/smart?disk=${encodeURIComponent(d.devpath)}`, {}, { timeoutMs: SMART_TIMEOUT }).catch(() => null)
      return evaluateDisk(d, smart, cfg)
    })
    return { connId, connName, node, at, disks: views, error: null }
  } catch (e) {
    return { connId, connName, node, at, disks: null, error: { ko: errText(e, false).slice(0, 300), en: errText(e, true).slice(0, 300) } }
  }
}

/** 노드 하나의 디스크 상태 (캐시) — stale=true 면 오래된 값을 바로 주고 뒤에서 새로 읽음 */
export async function nodeDisks(connId: string, node: string, opts: { maxAgeMs?: number; stale?: boolean; connName?: string; cfg?: DiskConfig } = {}): Promise<NodeDisks> {
  const k = `${connId}|${node}`
  const hit = cache.get(k)
  const maxAge = opts.maxAgeMs ?? DISK_CACHE_MS
  if (hit) {
    if (Date.now() - hit.at < maxAge) return hit
    if (opts.stale) { refresh(k, connId, node, opts).catch(() => {}); return hit }
  }
  return refresh(k, connId, node, opts)
}

function refresh(k: string, connId: string, node: string, opts: { connName?: string; cfg?: DiskConfig }): Promise<NodeDisks> {
  const running = inflight.get(k)
  if (running) return running
  const p = (async () => {
    const cfg = opts.cfg || (await getDiskConfig())
    let connName = opts.connName || ""
    if (!connName) connName = (await prisma.connection.findUnique({ where: { id: connId }, select: { name: true } }).catch(() => null))?.name || connId
    const r = await readNode(connId, connName, node, cfg)
    cache.set(k, r)
    return r
  })().finally(() => inflight.delete(k))
  inflight.set(k, p)
  return p
}

/** 모든 노드 (하드웨어 감시·화면) */
export async function allNodeDisks(opts: { maxAgeMs?: number; stale?: boolean } = {}): Promise<NodeDisks[]> {
  const cfg = await getDiskConfig()
  const nodes = await listPveNodes()
  return mapLimited(nodes, 4, n => nodeDisks(n.connId, n.node, { ...opts, connName: n.connName, cfg }))
}

/** 캐시에 있는 것만 (기다리지 않음) */
export const cachedNodeDisks = (connId: string, node: string) => cache.get(`${connId}|${node}`) || null
