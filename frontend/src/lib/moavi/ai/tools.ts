// MOAVI AI 도구 — AI 어시스턴트(오른쪽 패널)와 MOAVI MCP 서버(/api/v1/moavi/mcp)가 함께 쓰는 조회 전용 도구 모음
//
//  원칙
//   - 조회만 (VM 시작·정지·삭제 등 제어 도구 없음) — 예외: VM 배포 '요청' 도구(deploy_*)는 승인 대기 요청만 남기고, 실행은 관리자 승인 뒤
//   - 호출한 사용자의 권한 그대로: 테넌트 연결 범위 → RBAC 인프라 범위 → 노드·VM 조회 권한
//     MOAVI MCP 서버는 토큰을 발급한 관리자의 권한으로 실행 + 토큰에 고른 조회 범위 — 도구마다 필요한 범위는 scopes
//   - 결과는 LLM 에 넣기 좋게 짧게 (숫자 반올림, 개수 제한)
//   - 비밀 값(cloud-init 비밀번호, SSH 키 등)은 내보내지 않음
//
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/ai/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { getSessionPrisma } from "@/lib/tenant"
import { pveFetch } from "@/lib/proxmox/client"
import { getConnectionById } from "@/lib/connections/getConnection"
import { filterNodesByPermission, filterVmsByPermission, PERMISSIONS } from "@/lib/rbac"
import { allowedConnections, deployScope } from "@/lib/moavi/scope"
import { engineCall } from "@/lib/moavi/engineProxy"
import { REPORT_TYPES, typeText } from "@/lib/moavi/reports/html"

import { OPS_TOOLS } from "./opsTools"

// en: 대화 언어가 영어 · email·via·viaName: VM 배포 요청을 남길 때 요청자 표시 (AI 도우미 = ai, MOAVI MCP 서버 = mcp + 토큰 이름)
export type ToolCtx = { userId: string; tenantId: string; en?: boolean; email?: string; via?: "ai" | "mcp"; viaName?: string }

export type ToolDef = {
  name: string
  description: string
  parameters: { type: "object"; properties: Record<string, any>; required?: string[] }
  /** 화면의 '조회한 데이터'에 보일 한 줄 설명 (en: 대화 언어가 영어) */
  label: (args: any, en?: boolean) => string
  run: (ctx: ToolCtx, args: any) => Promise<any>
  /** MOAVI MCP 토큰에 필요한 조회 범위 — 모두 있어야 목록에 보이고 호출됨. 없으면 MCP 에 내놓지 않음 (화면 전용 도구) */
  scopes?: string[]
}

const PVE_TIMEOUT = { timeoutMs: 12_000 }
const CACHE_MS = 15_000
const GiB = 1024 ** 3
const r1 = (n: any) => (typeof n === "number" && Number.isFinite(n) ? Math.round(n * 10) / 10 : null)
const pct = (a: any, b: any) => (typeof a === "number" && b ? r1((a / b) * 100) : null)
const gib = (b: any) => (typeof b === "number" && b > 0 ? r1(b / GiB) : null)
const days = (s: any) => (typeof s === "number" && s > 0 ? r1(s / 86400) : 0)

// ---------- 인벤토리 (권한 필터 포함) ----------
const rawCache = new Map<string, { at: number; conn: any; resources: any[] }>()

async function rawResources(c: { id: string; name: string; tenantId?: string | null }) {
  const hit = rawCache.get(c.id)
  if (hit && Date.now() - hit.at < CACHE_MS) return hit
  const conn = await getConnectionById(c.id, c.tenantId ?? undefined)
  const resources = (await pveFetch<any[]>(conn, "/cluster/resources", {}, PVE_TIMEOUT)) || []
  const entry = { at: Date.now(), conn, resources }
  rawCache.set(c.id, entry)
  return entry
}

type Inventory = { nodes: any[]; vms: any[]; storages: any[]; conns: Map<string, { name: string; conn: any }>; errors: string[] }

async function inventory(ctx: ToolCtx): Promise<Inventory> {
  const conns = await allowedConnections(ctx.tenantId)
  const nodes: any[] = []
  const vms: any[] = []
  const storages: any[] = []
  const map = new Map<string, { name: string; conn: any }>()
  const errors: string[] = []
  await Promise.all(conns.map(async c => {
    try {
      const { conn, resources } = await rawResources(c)
      map.set(c.id, { name: c.name, conn })
      for (const r of resources) {
        if (r.type === "node") nodes.push({ connId: c.id, cluster: c.name, ...r })
        else if ((r.type === "qemu" || r.type === "lxc") && !r.template) vms.push({ connId: c.id, cluster: c.name, ...r })
        else if (r.type === "storage") storages.push({ connId: c.id, cluster: c.name, ...r })
      }
    } catch (e: any) {
      errors.push(`${c.name}: ${String(e?.message || e).slice(0, 100)}`)
    }
  }))
  const nodeOk = new Set(
    (await filterNodesByPermission(ctx.userId, nodes.map(n => ({ connId: n.connId, node: n.node })), PERMISSIONS.NODE_VIEW, ctx.tenantId))
      .map((n: any) => `${n.connId}/${n.node}`),
  )
  const vmOk = new Set(
    (await filterVmsByPermission(ctx.userId, vms.map(v => ({ connId: v.connId, node: v.node, type: v.type, vmid: String(v.vmid) })), PERMISSIONS.VM_VIEW, ctx.tenantId))
      .map((v: any) => `${v.connId}/${v.vmid}`),
  )
  return {
    nodes: nodes.filter(n => nodeOk.has(`${n.connId}/${n.node}`)),
    vms: vms.filter(v => vmOk.has(`${v.connId}/${v.vmid}`)),
    storages: storages.filter(s => nodeOk.has(`${s.connId}/${s.node}`)),
    conns: map,
    errors,
  }
}

const nodeRow = (n: any) => ({
  cluster: n.cluster, node: n.node, status: n.status,
  cpu_pct: n.status === "online" ? r1((n.cpu || 0) * 100) : null, cores: n.maxcpu,
  mem_pct: n.status === "online" ? pct(n.mem, n.maxmem) : null, mem_total_gib: gib(n.maxmem),
  uptime_days: days(n.uptime),
})

const vmRow = (v: any) => ({
  cluster: v.cluster, node: v.node, vmid: v.vmid, name: v.name, type: v.type === "lxc" ? "container" : "vm", status: v.status,
  cpu_pct: v.status === "running" ? r1((v.cpu || 0) * 100) : null, vcpus: v.maxcpu,
  mem_pct: v.status === "running" ? pct(v.mem, v.maxmem) : null, mem_gib: gib(v.maxmem), disk_gib: gib(v.maxdisk),
  uptime_days: days(v.uptime), tags: v.tags || undefined,
})

function contains(hay: any, needle?: string) {
  return !needle || String(hay || "").toLowerCase().includes(String(needle).toLowerCase())
}

// ---------- VM 배포 도구 공통 ----------
async function canDeploy(ctx: ToolCtx) {
  const { hasPermission } = await import("@/lib/rbac")
  return hasPermission({ userId: ctx.userId, permission: PERMISSIONS.VM_CREATE, tenantId: ctx.tenantId }).catch(() => false)
}

/**
 * VM 배포는 MOAVI 엔진 (/moavi/deploy — 배포 라우트와 같은 X-MOAVI-Context):
 *  연결 범위 + 엔진이 알려 준 후보 노드를 노드 조회 권한으로 거른 목록 (lib/moavi/scope.ts deployScope)
 *  via·viaName 은 요청자 표시용 (AI 도우미 = ai, MOAVI MCP 서버 = mcp + 토큰 이름)
 */
async function deployContext(ctx: ToolCtx) {
  return {
    en: !!ctx.en,
    user: { userId: ctx.userId, ...(ctx.email ? { email: ctx.email } : {}) },
    via: ctx.via || "ai",
    viaName: ctx.viaName,
    ...(await deployScope({ userId: ctx.userId, tenantId: ctx.tenantId })),
  }
}

const DEPLOY_PARAMS: ToolDef["parameters"] = {
  type: "object",
  properties: {
    cluster: { type: "string", description: "클러스터 이름 (하나뿐이면 생략)" },
    template: { type: "string", description: "cloud-init 템플릿 vmid 또는 이름 (템플릿이 있으면 이것)" },
    iso: { type: "string", description: "템플릿이 없을 때 ISO volid 또는 파일 이름 (설치는 콘솔에서)" },
    ostype: { type: "string", enum: ["l26", "win11", "win10", "other"], description: "ISO 일 때 OS 종류 (생략하면 파일 이름으로 추정)" },
    count: { type: "integer", description: "대수 (1~10)" },
    namePrefix: { type: "string", description: "이름 앞부분 — 여러 대면 -01, -02 를 붙임" },
    names: { type: "array", items: { type: "string" }, description: "이름 목록 (영문 소문자·숫자·하이픈)" },
    cores: { type: "integer" },
    memoryGiB: { type: "number" },
    diskGiB: { type: "integer" },
    storage: { type: "string", description: "디스크 저장소 (생략하면 추천)" },
    bridge: { type: "string", description: "네트워크 브리지 (생략하면 vmbr0)" },
    vlan: { type: "integer" },
    ipMode: { type: "string", enum: ["dhcp", "static"] },
    ips: { type: "array", items: { type: "string" }, description: "고정 IP 목록 CIDR (예: 10.0.0.11/24), VM 순서대로" },
    gateway: { type: "string" },
    dns: { type: "string" },
    ciuser: { type: "string", description: "만들 계정 이름 (cloud-init)" },
    sshKey: { type: "string", description: "SSH 공개 키 (선택)" },
    ha: { type: "boolean", description: "HA 등록" },
    nodes: { type: "array", items: { type: "string" }, description: "노드를 직접 정할 때만 (VM 순서대로, 없으면 추천)" },
    description: { type: "string" },
  },
}

function planView(plan: any, en: boolean) {
  const s = plan.spec
  return {
    cluster: s.cluster,
    source: s.source.kind === "template" ? { template: s.source.name, vmid: s.source.vmid } : { iso: String(s.source.volid).split("/").pop(), ostype: s.source.ostype },
    spec: { cores: s.cores, memory_gib: s.memoryMiB / 1024, disk_gib: s.diskGiB, storage: s.storage, bridge: s.bridge, vlan: s.vlan || undefined, ip: s.ipMode, ips: s.ips, gateway: s.gateway, user: s.ciuser, ssh_key: !!s.sshKey, ha: s.ha },
    vms: plan.placement.map((p: any) => ({ name: p.name, node: p.node, why: en ? p.reason.en : p.reason.ko })),
    warnings: plan.warnings.map((w: any) => (en ? w.en : w.ko)),
  }
}

// ---------- 도구 ----------
export const TOOLS: ToolDef[] = [
  {
    name: "infra_summary",
    scopes: ["nodes:read"],
    description: "가상화 인프라 전체 요약: 클러스터·노드(정상/중단)·가상서버(운영/정지) 수, 전체 CPU·메모리 사용률, 사용률 높은 노드, 용량 부족 스토리지. 상태를 물으면 먼저 호출.",
    parameters: { type: "object", properties: {} },
    label: (_a, en) => (en ? "Infrastructure summary" : "인프라 전체 요약"),
    run: async ctx => {
      const inv = await inventory(ctx)
      const online = inv.nodes.filter(n => n.status === "online")
      const sum = (a: any[], f: (x: any) => number) => a.reduce((s, x) => s + (f(x) || 0), 0)
      return {
        clusters: [...new Set(inv.nodes.map(n => n.cluster))],
        nodes: { total: inv.nodes.length, online: online.length, offline: inv.nodes.filter(n => n.status !== "online").map(n => `${n.cluster}/${n.node}`) },
        guests: { total: inv.vms.length, running: inv.vms.filter(v => v.status === "running").length, stopped: inv.vms.filter(v => v.status !== "running").length },
        cpu_pct: pct(sum(online, n => (n.cpu || 0) * (n.maxcpu || 0)), sum(online, n => n.maxcpu)),
        mem_pct: pct(sum(online, n => n.mem), sum(online, n => n.maxmem)),
        busiest_nodes: online.map(nodeRow).sort((a, b) => Math.max(b.cpu_pct || 0, b.mem_pct || 0) - Math.max(a.cpu_pct || 0, a.mem_pct || 0)).slice(0, 5),
        fullest_storages: inv.storages.filter(s => s.maxdisk).map(s => ({ cluster: s.cluster, storage: s.storage, node: s.shared ? "shared" : s.node, used_pct: pct(s.disk, s.maxdisk) }))
          .sort((a, b) => (b.used_pct || 0) - (a.used_pct || 0)).filter((s, i, arr) => arr.findIndex(x => x.cluster === s.cluster && x.storage === s.storage && x.node === s.node) === i).slice(0, 5),
        errors: inv.errors.length ? inv.errors : undefined,
      }
    },
  },
  {
    name: "list_nodes",
    scopes: ["nodes:read"],
    description: "물리 서버(노드) 목록과 상태·CPU·메모리 사용률·가동 일수.",
    parameters: { type: "object", properties: { cluster: { type: "string", description: "클러스터 이름 일부 (선택)" } } },
    label: (a, en) => `${en ? "Nodes" : "노드 목록"}${a?.cluster ? ` (${a.cluster})` : ""}`,
    run: async (ctx, a) => {
      const inv = await inventory(ctx)
      return inv.nodes.filter(n => contains(n.cluster, a?.cluster)).map(nodeRow)
    },
  },
  {
    name: "list_vms",
    scopes: ["vms:read"],
    description: "가상서버(VM·컨테이너) 검색. 이름·상태·노드·클러스터로 거르고 CPU·메모리·가동 일수로 정렬.",
    parameters: {
      type: "object",
      properties: {
        name_contains: { type: "string", description: "이름에 포함된 글자" },
        status: { type: "string", enum: ["running", "stopped"], description: "운영 중 또는 정지" },
        node: { type: "string" },
        cluster: { type: "string" },
        sort_by: { type: "string", enum: ["cpu", "mem", "name", "uptime"], description: "정렬 기준 (기본 name)" },
        limit: { type: "integer", description: "최대 개수 (기본 30, 최대 200)" },
      },
    },
    label: (a, en) => en
      ? `VM search${a?.status ? ` · ${a.status === "running" ? "running" : "stopped"}` : ""}${a?.sort_by ? ` · by ${a.sort_by}` : ""}${a?.name_contains ? ` · '${a.name_contains}'` : ""}`
      : `가상서버 조회${a?.status ? ` · ${a.status === "running" ? "운영" : "정지"}` : ""}${a?.sort_by ? ` · ${a.sort_by} 순` : ""}${a?.name_contains ? ` · '${a.name_contains}'` : ""}`,
    run: async (ctx, a) => {
      const inv = await inventory(ctx)
      let rows = inv.vms
        .filter(v => contains(v.name, a?.name_contains) && contains(v.node, a?.node) && contains(v.cluster, a?.cluster))
        .filter(v => !a?.status || (a.status === "running" ? v.status === "running" : v.status !== "running"))
        .map(vmRow)
      const key = a?.sort_by || "name"
      rows = rows.sort((x: any, y: any) =>
        key === "cpu" ? (y.cpu_pct ?? -1) - (x.cpu_pct ?? -1)
          : key === "mem" ? (y.mem_pct ?? -1) - (x.mem_pct ?? -1)
            : key === "uptime" ? (y.uptime_days ?? 0) - (x.uptime_days ?? 0)
              : String(x.name).localeCompare(String(y.name)))
      const limit = Math.min(200, Math.max(1, Number(a?.limit) || 30))
      return { total_matched: rows.length, items: rows.slice(0, limit) }
    },
  },
  {
    name: "get_vm",
    scopes: ["vms:read"],
    description: "가상서버 한 대의 상세: 상태·자원·디스크·네트워크 구성·최근 1시간 평균 CPU·메모리.",
    parameters: { type: "object", properties: { vmid: { type: "integer" }, name: { type: "string", description: "vmid 를 모를 때 이름" } } },
    label: (a, en) => `${en ? "VM details" : "가상서버 상세"} (${a?.vmid ?? a?.name ?? "?"})`,
    run: async (ctx, a) => {
      const inv = await inventory(ctx)
      const v = inv.vms.find(x => (a?.vmid ? Number(x.vmid) === Number(a.vmid) : String(x.name).toLowerCase() === String(a?.name || "").toLowerCase()))
        || (a?.name ? inv.vms.find(x => contains(x.name, a.name)) : undefined)
      if (!v) return { error: "해당 가상서버를 찾지 못했거나 조회 권한이 없습니다" }
      const conn = inv.conns.get(v.connId)?.conn
      const base = `/nodes/${encodeURIComponent(v.node)}/${v.type}/${v.vmid}`
      const [cfg, rrd] = await Promise.all([
        pveFetch<any>(conn, `${base}/config`, {}, PVE_TIMEOUT).catch(() => ({})),
        pveFetch<any[]>(conn, `${base}/rrddata?timeframe=hour&cf=AVERAGE`, {}, PVE_TIMEOUT).catch(() => []),
      ])
      // 설정은 허용 목록의 키만 (비밀번호·SSH 키 제외)
      const config: Record<string, any> = {}
      for (const [k, val] of Object.entries(cfg || {})) {
        if (/^(cores|sockets|memory|balloon|ostype|onboot|agent|machine|bios|cpu|numa|boot|hostname|arch|swap|protection)$/.test(k)
          || /^(scsi|virtio|sata|ide|efidisk|tpmstate|net|mp|rootfs|hostpci|usb)\d*$/.test(k)) config[k] = String(val).slice(0, 160)
      }
      if (cfg?.description) config.description = String(cfg.description).slice(0, 200)
      const pts = (rrd || []).filter((p: any) => typeof p?.cpu === "number")
      return {
        ...vmRow(v),
        config,
        last_hour: pts.length ? {
          cpu_avg_pct: r1((pts.reduce((s: number, p: any) => s + p.cpu, 0) / pts.length) * 100),
          cpu_max_pct: r1(Math.max(...pts.map((p: any) => p.cpu)) * 100),
          mem_avg_pct: pct(pts.reduce((s: number, p: any) => s + (p.mem || 0), 0) / pts.length, v.maxmem),
        } : null,
      }
    },
  },
  {
    name: "list_storage",
    scopes: ["storage:read"],
    description: "스토리지(저장소) 사용량·사용률, 사용률 높은 순.",
    parameters: { type: "object", properties: { min_used_pct: { type: "number", description: "이 사용률 이상만 (선택)" } } },
    label: (a, en) => `${en ? "Storage usage" : "스토리지 사용 현황"}${a?.min_used_pct ? (en ? ` (≥ ${a.min_used_pct}%)` : ` (${a.min_used_pct}% 이상)`) : ""}`,
    run: async (ctx, a) => {
      const inv = await inventory(ctx)
      const seen = new Set<string>()
      return inv.storages
        .filter(s => s.maxdisk && s.status === "available")
        .filter(s => { const k = s.shared ? `${s.connId}/${s.storage}` : `${s.connId}/${s.node}/${s.storage}`; if (seen.has(k)) return false; seen.add(k); return true })
        .map(s => ({ cluster: s.cluster, storage: s.storage, type: s.plugintype, scope: s.shared ? "shared" : s.node, used_gib: gib(s.disk), total_gib: gib(s.maxdisk), used_pct: pct(s.disk, s.maxdisk) }))
        .filter(s => !a?.min_used_pct || (s.used_pct || 0) >= Number(a.min_used_pct))
        .sort((x, y) => (y.used_pct || 0) - (x.used_pct || 0))
    },
  },
  {
    name: "backup_status",
    scopes: ["backups:read", "nodes:read"],
    description: "최근 N일 백업(vzdump) 작업 결과: 성공·경고·실패 건수와 실패 목록.",
    parameters: { type: "object", properties: { days: { type: "integer", description: "최근 며칠 (기본 1, 최대 31)" } } },
    label: (a, en) => { const d = Math.min(31, Math.max(1, Number(a?.days) || 1)); return en ? `Backup results (last ${d} day(s))` : `백업 결과 (최근 ${d}일)` },
    run: async (ctx, a) => {
      const d = Math.min(31, Math.max(1, Number(a?.days) || 1))
      const since = Math.floor(Date.now() / 1000) - d * 86400
      const inv = await inventory(ctx)
      const tasks: any[] = []
      await Promise.all(inv.nodes.filter(n => n.status === "online").map(async n => {
        const conn = inv.conns.get(n.connId)?.conn
        const list = await pveFetch<any[]>(conn, `/nodes/${encodeURIComponent(n.node)}/tasks?typefilter=vzdump&since=${since}&limit=500&source=all`, {}, PVE_TIMEOUT).catch(() => [])
        for (const t of list || []) if (t?.status !== undefined) tasks.push({ cluster: n.cluster, node: n.node, target: t.id || "all", status: String(t.status), started: new Date((t.starttime || 0) * 1000).toISOString() })
      }))
      const fail = tasks.filter(t => t.status !== "OK" && !/^WARNINGS/i.test(t.status))
      return {
        days: d, total: tasks.length, ok: tasks.filter(t => t.status === "OK").length,
        warnings: tasks.filter(t => /^WARNINGS/i.test(t.status)).length, failed: fail.length,
        failures: fail.sort((x, y) => y.started.localeCompare(x.started)).slice(0, 20),
      }
    },
  },
  {
    name: "active_alerts",
    scopes: ["alerts:read"],
    description: "현재 활성 경보 목록 (심각도·메시지·대상·측정값).",
    parameters: { type: "object", properties: { severity: { type: "string", description: "critical / warning 등 (선택)" } } },
    label: (_a, en) => (en ? "Active alerts" : "활성 경보"),
    run: async (_ctx, a) => {
      const prisma = await getSessionPrisma()
      const rows = await (prisma as any).alert.findMany({
        where: { status: "active", ...(a?.severity ? { severity: String(a.severity) } : {}) },
        orderBy: { lastSeenAt: "desc" },
        take: 30,
        select: { severity: true, message: true, entityName: true, entityType: true, metric: true, currentValue: true, threshold: true, lastSeenAt: true },
      })
      return { count: rows.length, alerts: rows }
    },
  },
  {
    name: "gpu_status",
    scopes: ["nodes:read"],
    description: "GPU 인벤토리: 노드별 GPU 모델, 할당 방식(패스스루·vGPU)과 할당된 VM·vGPU 프로필, 사용률·메모리·온도(게스트 nvidia-smi), 유휴 GPU, vGPU 가능 여부.",
    parameters: { type: "object", properties: {} },
    label: (_a, en) => (en ? "GPU status" : "GPU 현황"),
    run: async () => {
      const { GET } = await import("@/app/api/v1/moavi/gpu/route")
      const j = await (await GET(new Request("http://localhost/api/v1/moavi/gpu"))).json()
      if (j?.error) return { error: j.error }
      return {
        summary: j.summary,
        gpus: (j.gpus || []).map((g: any) => ({ cluster: g.cluster, node: g.node, model: g.model, vendor: g.vendor, pci: g.pciId, mode: g.mode ?? "unassigned", vgpu_capable: !!g.mdev, vm: g.vm ? `${g.vm.name} (${g.vm.vmid}, ${g.vm.status})` : null, vgpus: g.vgpus?.length ? g.vgpus.map((v: any) => ({ vm: `${v.name} (${v.vmid}, ${v.status})`, profile: v.profile, util_pct: v.metrics?.util ?? null })) : undefined, util_pct: g.metrics?.util ?? null, mem_used_mib: g.metrics?.memUsedMiB ?? null, mem_total_mib: g.metrics?.memTotalMiB ?? null, temp_c: g.metrics?.tempC ?? null, note: g.metricsNote || undefined })),
      }
    },
  },
  {
    name: "san_status",
    scopes: ["nodes:read"],
    description: "공유 스토리지(SAN) 상태 — 읽기만: 클러스터별 FC HBA(WWPN·포트 상태·속도), iSCSI 세션, 멀티패스 장치(LUN WWID·크기·제조사)와 노드별 정상/끊긴 경로, 모든 노드에서 보이는지, 사용 중(VG) 여부, 아직 멀티패스로 등록하지 않은 LUN. '경로 끊김', 'LUN 이 안 보임', 'WWPN 알려줘' 질문에 사용. 노드 SSH 가 켜진 연결만.",
    parameters: { type: "object", properties: { cluster: { type: "string", description: "클러스터(연결) 이름 일부 (선택)" } } },
    label: (a, en) => `${en ? "SAN status" : "SAN 상태"}${a?.cluster ? ` (${a.cluster})` : ""}`,
    run: async (ctx, a) => {
      const { GET } = await import("@/app/api/v1/moavi/storage/san/route")
      const conns = (await allowedConnections(ctx.tenantId)).filter(c => !a?.cluster || String(c.name).toLowerCase().includes(String(a.cluster).toLowerCase()))
      const out = await Promise.all(conns.map(async c => {
        const j = await (await GET(new Request(`http://localhost/api/v1/moavi/storage/san?connId=${encodeURIComponent(c.id)}`) as any)).json()
        if (j?.error) return { cluster: c.name, error: j.error }
        return {
          cluster: c.name,
          nodes: (j.nodes || []).map((n: any) => n.error ? { node: n.node, error: n.error } : {
            node: n.node, fc: n.fc.map((h: any) => ({ hba: h.host, wwpn: h.wwpn, state: h.state, speed: h.speed })),
            iscsi_iqn: n.iqn || undefined, iscsi_sessions: n.iscsi.length, multipath: n.multipath,
          }),
          luns: (j.luns || []).map((l: any) => ({ device: l.name, wwid: l.wwid, size_gib: Math.round(l.sizeBytes / 1024 ** 3), vendor: `${l.vendor} ${l.product}`.trim(), on_all_nodes: l.onAllNodes, failed_paths: l.failedPaths, paths: l.nodes, in_use: l.inUse || null })),
          unregistered_luns: (j.candidates || []).map((c: any) => ({ wwid: c.wwid, size_gib: Math.round(c.sizeBytes / 1024 ** 3), vendor: `${c.vendor} ${c.model}`.trim(), transport: c.tran, paths_per_node: c.nodes, on_all_nodes: c.onAllNodes })),
        }
      }))
      return { clusters: out }
    },
  },
  {
    name: "hardware_health",
    scopes: ["nodes:read"],
    description: "서버 하드웨어 상태(BMC: iDRAC·iLO·XCC·Supermicro 등): 종합 상태, 전원, 최고 온도, 팬·전원공급장치·전압·메모리 이상과 원인, 저장 장치(RAID 컨트롤러·디스크·볼륨) 상태, NIC 링크 상태, UPS(정전·배터리 운전·배터리 잔량·남은 시간·교체 필요·부하), 노드 디스크(SSD·HDD) 남은 수명·SMART 이상·사용 시간·온도, 소비 전력, BMC 이벤트 로그(SEL) 최근 경고·위험, 하드웨어 감시 기록(언제 이상이 생기고 복구됐는지, 알림 메일 발송). '왜 위험인지', '언제부터', '최근 하드웨어 문제' 질문에 사용.",
    parameters: {
      type: "object",
      properties: {
        only_problems: { type: "boolean", description: "이상 있는 서버만" },
        server: { type: "string", description: "BMC 이름 또는 노드 이름 일부 (특정 서버만)" },
        history_days: { type: "number", description: "감시 기록을 며칠 치 볼지 (기본 7, 최대 30)" },
      },
    },
    label: (a, en) => `${en ? "Hardware health" : "하드웨어 상태"}${a?.server ? ` (${a.server})` : ""}${a?.only_problems ? (en ? " (problems only)" : " (이상만)") : ""}`,
    run: async (ctx, a) => {
      const { GET } = await import("@/app/api/v1/moavi/hardware/route")
      const j = await (await GET(new Request("http://localhost/api/v1/moavi/hardware"))).json()
      if (j?.error) return { error: j.error }
      // 하드웨어 감시 상태: 이상이 생긴 시각·메일 발송·최근 발생/복구 기록 (BMC 를 다시 묻지 않음)
      const { getMonitorState } = await import("@/lib/moavi/bmc/monitor")
      const mon = await getMonitorState().catch(() => null)
      const en = !!ctx.en
      const pickText = (t: any) => (t && typeof t === "object" ? (en ? t.en : t.ko) : t)
      const iso = (ms?: number | null) => (ms ? new Date(ms).toISOString() : null)
      const days = Math.min(30, Math.max(1, Number(a?.history_days) || 7))
      const fromMs = Date.now() - days * 86400_000
      let rows = (j.servers || []).map((r: any) => {
        const ms = mon?.servers?.[r.id]
        const events = (mon?.events || []).filter((e: any) => e.serverId === r.id && e.at >= fromMs && e.kind !== "merged").slice(0, 20)
        return {
          name: r.name, node: r.node, health: r.status?.health ?? "unreachable", error: r.error || undefined,
          model: r.status ? `${r.status.manufacturer} ${r.status.model}`.trim() : undefined, serial: r.status?.serial || undefined,
          bios: r.status?.biosVersion || undefined, bmc_firmware: r.status?.bmcFirmware || undefined, power: r.status?.powerState,
          max_temp_c: r.status?.temps?.length ? Math.max(...r.status.temps.map((t: any) => t.value ?? 0)) : null,
          watts: r.status?.powerWatts ?? null,
          issues: r.status?.issues?.length ? r.status.issues : undefined,
          storage: r.status?.storage?.length ? r.status.storage.map((s: any) => ({ controller: s.name, health: s.health, drives: s.drives, problems: s.bad?.length ? s.bad : undefined })) : undefined,
          nic_links: r.status?.nics?.length ? r.status.nics.map((n: any) => ({ name: n.name, link: n.link, speed_mbps: n.speedMbps })) : undefined,
          bmc_event_log: r.status?.log?.length ? r.status.log : ms?.log?.length ? ms.log : undefined,
          monitoring: ms ? {
            last_checked: iso(ms.checkedAt),
            active: Object.values(ms.active || {}).map((x: any) => ({ severity: x.severity, issue: pickText(x.text), since: iso(x.since), emailed: iso(x.notifiedAt) })),
            history: events.length ? events.map((e: any) => ({ at: iso(e.at), kind: e.kind, severity: e.severity, issue: pickText(e.text) })) : undefined,
          } : undefined,
        }
      })
      if (a?.server) {
        const q = String(a.server).toLowerCase()
        rows = rows.filter((r: any) => `${r.name} ${r.node || ""}`.toLowerCase().includes(q))
      }
      if (a?.only_problems) rows = rows.filter((r: any) => r.health !== "OK" || r.monitoring?.active?.length)
      // UPS (SNMP) — 전원·배터리·부하
      let ups: any[] | undefined
      try {
        const { GET: upsGet } = await import("@/app/api/v1/moavi/ups/route")
        const u = await (await upsGet(new Request("http://localhost/api/v1/moavi/ups"))).json()
        ups = (u?.devices || []).map((d: any) => ({
          name: d.name, location: d.location || undefined, health: d.status?.health ?? "unreachable", error: d.error || undefined,
          model: d.status ? [d.status.vendor, d.status.model].filter(Boolean).join(" ") : undefined,
          power_source: d.status?.source, battery_pct: d.status?.chargePct ?? null, runtime_min: d.status?.runtimeMin ?? null,
          battery_replace: d.status?.replaceBattery ?? null, load_pct: d.status?.loadPct ?? null, input_volts: d.status?.inputVolts ?? null,
          issues: d.status?.issues?.length ? d.status.issues : undefined,
        }))
        if (a?.only_problems) ups = ups.filter(x => x.health !== "OK")
        if (!ups.length) ups = undefined
      } catch {}
      // 노드 디스크 수명·SMART (Proxmox 노드 API, 15분 캐시 — lib/moavi/disks)
      let disks: any[] | undefined
      try {
        const { GET: diskGet } = await import("@/app/api/v1/moavi/disks/route")
        const dj = await (await diskGet(new Request("http://localhost/api/v1/moavi/disks"))).json()
        disks = (dj?.nodes || []).flatMap((n: any) => (n.disks || []).map((d: any) => ({
          node: n.node, device: d.devpath, model: d.model || undefined, serial: d.serial || undefined, type: d.type, state: d.state, smart_health: d.health,
          life_left_pct: d.lifePct, life_source: d.lifeSource === "rule" ? "estimated (administrator rule)" : d.lifeSource || undefined,
          power_on_hours: d.hours ?? undefined, temp_c: d.tempC ?? undefined, issues: d.alarms?.length ? d.alarms.map((x: any) => x.text) : undefined,
        })))
        if (a?.server) { const q = String(a.server).toLowerCase(); disks = disks!.filter(x => String(x.node).toLowerCase().includes(q)) }
        if (a?.only_problems) disks = disks!.filter(x => x.state !== "ok")
        if (!disks!.length) disks = undefined
      } catch {}
      return {
        ups,
        disks,
        summary: j.summary, configured: j.configured,
        monitoring: mon ? { enabled: mon.enabled, last_run: iso(mon.lastRunAt), last_mail: mon.lastMail ? { at: iso(mon.lastMail.at), ok: mon.lastMail.ok, error: mon.lastMail.error } : null } : null,
        history_days: days,
        servers: rows,
      }
    },
  },
  {
    name: "open_report",
    description: "한국형 보고서 화면을 조건을 채워 연다 (사용자가 보고서·보고를 요청할 때). type: ops(운영 현황 보고), resource(자원 사용 현황 및 증설 검토), asset(가상서버 대장), sizing(VM 자원 사용 분석·하드웨어 사이징 — p95·동시 최대·IOPS·대역폭). 날짜는 YYYY-MM-DD.",
    parameters: {
      type: "object",
      properties: { type: { type: "string", enum: ["ops", "resource", "asset", "sizing"] }, from: { type: "string" }, to: { type: "string" } },
      required: ["type"],
    },
    label: (a, en) => `${en ? "Preparing report" : "보고서 준비"} (${REPORT_TYPES[a?.type as keyof typeof REPORT_TYPES] ? typeText(a.type, en ? "en" : "ko").short : a?.type})`,
    run: async (_ctx, a) => {
      const type = ["ops", "resource", "asset", "sizing"].includes(a?.type) ? a.type : "ops"
      const q = new URLSearchParams({ type })
      if (/^\d{4}-\d{2}-\d{2}$/.test(a?.from || "")) q.set("from", a.from)
      if (/^\d{4}-\d{2}-\d{2}$/.test(a?.to || "")) q.set("to", a.to)
      return { action: "open", url: `/operations/reports?${q}`, title: typeText(type, _ctx.en ? "en" : "ko").title }
    },
  },
  // ---------- VM 배포 (생성 '요청'만 — 실행은 관리자가 화면에서 승인한 뒤, 삭제·정지 도구 없음) ----------
  {
    name: "deploy_options",
    scopes: ["deploy:request"],
    description: "VM 배포 준비: 클러스터별 cloud-init 템플릿, ISO 파일, 디스크 저장소, 네트워크 브리지, 노드별 CPU·메모리 여유. 사용자가 VM 을 만들어 달라고 하면 먼저 호출해 템플릿이 있는지 보고 선택지를 보여 주며 사양을 질문.",
    parameters: { type: "object", properties: { cluster: { type: "string", description: "클러스터 이름 일부 (선택)" } } },
    label: (a, en) => `${en ? "Deployment options" : "VM 배포 선택지"}${a?.cluster ? ` (${a.cluster})` : ""}`,
    run: async (ctx, a) => {
      if (!(await canDeploy(ctx))) return { error: ctx.en ? "No permission to create VMs" : "VM 생성 권한이 없습니다" }
      const o = await engineCall<{ limits: any; clusters: any[] }>("GET", "/moavi/deploy?options=1", undefined, await deployContext(ctx))
      return {
        limits: o.limits,
        clusters: (o.clusters || []).filter((c: any) => contains(c.cluster, a?.cluster)).map((c: any) => ({
          connId: c.connId, cluster: c.cluster, error: c.error,
          templates: c.templates.map(t => ({ vmid: t.vmid, name: t.name, node: t.node, cloud_init: t.cloudInit, disk_gib: t.diskGiB, storage: t.storage, shared: t.shared })),
          isos: c.isos.slice(0, 60).map(i => ({ volid: i.volid, name: i.name, node: i.node || "shared" })),
          storages: c.storages.map(s => ({ storage: s.storage, type: s.type, shared: s.shared, free_gib: s.freeGiB })),
          bridges: c.bridges,
          nodes: c.nodes.map(n => ({ node: n.node, cores: n.cores, cpu_pct: n.cpuPct, mem_free_gib: n.memFreeGiB, mem_total_gib: n.memTotalGiB })),
        })),
      }
    },
  },
  {
    name: "deploy_plan",
    scopes: ["deploy:request"],
    description: "VM 배포 계획 미리보기 (저장·실행하지 않음): 입력을 검사하고 VM 마다 추천 노드와 이유, 경고를 돌려줌. 사용자에게 이 계획을 보여 주고 확인을 받은 뒤 deploy_request 를 호출. template(템플릿 vmid 또는 이름) 또는 iso(volid 또는 파일 이름) 중 하나. 비밀번호는 묻지 말 것 (관리자가 승인 화면에서 입력).",
    parameters: DEPLOY_PARAMS,
    label: (a, en) => `${en ? "Deployment plan" : "VM 배포 계획"} (${a?.names?.join(", ") || a?.namePrefix || "?"})`,
    run: async (ctx, a) => {
      if (!(await canDeploy(ctx))) return { error: ctx.en ? "No permission to create VMs" : "VM 생성 권한이 없습니다" }
      const plan = await engineCall("POST", "/moavi/deploy?action=plan", a || {}, await deployContext(ctx))
      return planView(plan, !!ctx.en)
    },
  },
  {
    name: "deploy_request",
    scopes: ["deploy:request"],
    description: "VM 배포 요청 등록 — 사용자가 deploy_plan 의 계획을 확인한 뒤에만 호출. 바로 만들지 않고 '승인 대기'로 저장되며, 관리자가 VM 배포 화면에서 승인하면 그때 만들어짐. 인자는 deploy_plan 과 같음.",
    parameters: DEPLOY_PARAMS,
    label: (a, en) => `${en ? "Deployment request" : "VM 배포 요청"} (${a?.names?.join(", ") || a?.namePrefix || "?"})`,
    run: async (ctx, a) => {
      if (!(await canDeploy(ctx))) return { error: ctx.en ? "No permission to create VMs" : "VM 생성 권한이 없습니다" }
      // 계획 검사·저장(승인 대기)·감사는 엔진 — 답: { request: { id, spec, placement, … }, warnings }
      const out = await engineCall<{ request: any; warnings: any[] }>("POST", "/moavi/deploy", a || {}, await deployContext(ctx))
      const rec = out.request
      return {
        ...planView({ spec: rec.spec, placement: rec.placement, warnings: out.warnings || [] }, !!ctx.en),
        request_id: rec.id,
        status: "pending_approval",
        note: ctx.en ? "Saved as waiting for approval. Nothing is created until an administrator approves it on the VM Deployment screen." : "승인 대기로 저장했습니다. 관리자가 VM 배포 화면에서 승인해야 만들어집니다.",
        action: "open",
        url: `/automation/deploy?id=${rec.id}`,
        title: ctx.en ? "VM Deployment" : "VM 배포",
      }
    },
  },
]

// 대화 안에서 확인받고 실행하는 운영 도구 (관리자만 — opsTools.ts)
TOOLS.push(...OPS_TOOLS)

export const TOOL_MAP = new Map(TOOLS.map(t => [t.name, t]))

/** LLM 에 넣을 결과 문자열 (너무 길면 자름) */
export function toolResultText(result: any, max = 8000): string {
  const s = JSON.stringify(result)
  return s.length > max ? `${s.slice(0, max)}…(생략됨, 조건을 좁혀 다시 조회)` : s
}
