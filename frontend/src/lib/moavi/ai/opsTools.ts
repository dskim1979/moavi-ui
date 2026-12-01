// MOAVI AI 운영 도구 — 대화 안에서 확인받고 실행 (AI 운영 도우미·MOAVI MCP 서버 공용, 관리자만)
//
//  도구: vm_power(시작·종료·강제 끄기·재시작) · vm_snapshot(스냅숏 만들기) · vm_migrate(다른 노드로 이동)
//        deploy_approve(VM 배포 요청 승인·실행) · deploy_status(배포 진행·결과)
//  두 단계 확인: confirm 없이 부르면 대상·영향만 보여 주고 아무것도 바꾸지 않음 → 사용자가 분명히 승인한 뒤 confirm=true 로 다시 호출
//  보안 정책(lib/moavi/mcp/policy.ts)의 '바꾸는 작업 허용'이 꺼져 있으면 모두 거절
//  권한: 설정 관리 권한(관리자) + 그 VM 에 대한 해당 권한(vm.start·vm.stop·vm.restart·vm.snapshot·vm.migrate)
//        MCP 는 토큰 범위 vm:operate / deploy:run (발급자는 늘 관리자)
//  하지 않는 것: 삭제(VM·디스크·스냅숏·백업), 스냅숏 되돌리기, 설정 변경 — 이런 도구는 만들지 않음
//  감사: 실행마다 감사 로그 (화면 AI·MCP 와 토큰 이름)
// 근거: Proxmox VE API — POST /nodes/{node}/{qemu|lxc}/{vmid}/status/{start|shutdown|stop|reboot},
//       POST .../snapshot, POST .../migrate, GET /nodes/{node}/tasks/{upid}/status — 원제작자 코드 사용 안 함
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/ai/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { pveFetch } from "@/lib/proxmox/client"
import { getConnectionById } from "@/lib/connections/getConnection"
import { filterVmsByPermission, hasPermission, PERMISSIONS } from "@/lib/rbac"
import { allowedConnections } from "@/lib/moavi/scope"
import { engineCall } from "@/lib/moavi/engineProxy"

import type { ToolCtx, ToolDef } from "./tools"

const T = { timeoutMs: 20_000 }
const enc = encodeURIComponent
const GiB = 1024 ** 3
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
const t = (ctx: ToolCtx) => (ko: string, en: string) => (ctx.en ? en : ko)

async function isAdmin(ctx: ToolCtx) {
  return hasPermission({ userId: ctx.userId, permission: PERMISSIONS.ADMIN_SETTINGS, tenantId: ctx.tenantId }).catch(() => false)
}

/** 관리자만 + 보안 정책의 '바꾸는 작업 허용'이 켜져 있을 때만 (MCP·화면 AI 공통) */
async function guardOps(ctx: ToolCtx): Promise<{ error: string } | null> {
  const tt = t(ctx)
  const { getMcpPolicy } = await import("@/lib/moavi/mcp/policy")
  if ((await getMcpPolicy()).allowOps === false) return { error: tt("보안 정책에서 AI 의 바꾸는 작업이 꺼져 있습니다 (설정 > MCP 연동 > MOAVI MCP 서버 > 보안)", "Changing actions by AI are turned off in the security policy (Settings → MCP Integrations → MOAVI MCP server → Security)") }
  if (!(await isAdmin(ctx))) return { error: tt("관리자(설정 관리 권한)만 할 수 있습니다", "Administrators only") }
  return null
}

type Guest = { connId: string; cluster: string; conn: any; node: string; type: "qemu" | "lxc"; vmid: number; name: string; status: string; hastate?: string; nodes: any[] }

/** vmid 또는 이름으로 VM 찾기 (볼 수 있는 연결 전체) — 이름이 여러 개면 오류 */
async function findGuest(ctx: ToolCtx, a: any): Promise<Guest | { error: string }> {
  const tt = t(ctx)
  if (!a?.vmid && !a?.name) return { error: tt("vmid 또는 name 을 주세요", "Give vmid or name") }
  const hits: Guest[] = []
  for (const c of await allowedConnections(ctx.tenantId)) {
    const conn = await getConnectionById(c.id, c.tenantId ?? undefined).catch(() => null)
    if (!conn) continue
    const res = (await pveFetch<any[]>(conn, "/cluster/resources", {}, T).catch(() => [])) || []
    const nodes = res.filter(r => r.type === "node")
    for (const r of res) {
      if ((r.type !== "qemu" && r.type !== "lxc") || r.template) continue
      const ok = a.vmid ? Number(r.vmid) === Number(a.vmid) : String(r.name || "").toLowerCase() === String(a.name).toLowerCase()
      if (ok) hits.push({ connId: c.id, cluster: c.name, conn, node: r.node, type: r.type, vmid: Number(r.vmid), name: String(r.name || r.vmid), status: r.status, hastate: r.hastate, nodes })
    }
  }
  if (!hits.length) return { error: tt("해당 VM 을 찾지 못했거나 볼 권한이 없습니다", "VM not found or not visible to you") }
  if (hits.length > 1) return { error: tt(`같은 이름이 여러 개입니다 — vmid 로 지정하세요: ${hits.map(h => `${h.vmid}(${h.cluster}/${h.node})`).join(", ")}`, `Several VMs match — give the vmid: ${hits.map(h => `${h.vmid}(${h.cluster}/${h.node})`).join(", ")}`) }
  return hits[0]
}

async function canOn(ctx: ToolCtx, g: Guest, perm: string) {
  const ok = await filterVmsByPermission(ctx.userId, [{ connId: g.connId, node: g.node, type: g.type, vmid: String(g.vmid) }], perm, ctx.tenantId).catch(() => [])
  return ok.length > 0
}

async function waitTask(conn: any, upid: any, maxMs: number): Promise<{ done: boolean; ok: boolean; status?: string }> {
  if (typeof upid !== "string" || !upid.startsWith("UPID:")) return { done: true, ok: true }
  const node = upid.split(":")[1]
  const t0 = Date.now()
  while (Date.now() - t0 < maxMs) {
    const s = await pveFetch<any>(conn, `/nodes/${enc(node)}/tasks/${enc(upid)}/status`, {}, T).catch(() => null)
    if (s?.status === "stopped") return { done: true, ok: !s.exitstatus || s.exitstatus === "OK" || /^WARNINGS/.test(String(s.exitstatus)), status: s.exitstatus }
    await sleep(2000)
  }
  return { done: false, ok: true }
}

async function auditOp(ctx: ToolCtx, g: Guest | null, op: string, ok: boolean, details: Record<string, any>) {
  const { audit } = await import("@/lib/audit")
  await audit({
    action: "update", category: "system", resourceType: g ? "vm" : "moavi_deploy", resourceId: g ? String(g.vmid) : details.request_id, resourceName: g?.name,
    userId: ctx.userId, userEmail: ctx.email, status: ok ? "success" : "failure",
    details: { op, via: ctx.via || "ai", viaName: ctx.viaName, cluster: g?.cluster, node: g?.node, ...details },
  }).catch(() => {})
}

/** VM 배포 요청 목록 (MOAVI 엔진 GET /moavi/deploy — 최근 것부터) */
async function listDeployRequests(ctx: ToolCtx): Promise<any[]> {
  const j = await engineCall<{ requests?: any[] }>("GET", "/moavi/deploy", undefined, { en: !!ctx.en, canApprove: false })
  return Array.isArray(j?.requests) ? j!.requests! : []
}

async function findDeployRequest(ctx: ToolCtx, id: string): Promise<any | null> {
  if (!id) return null
  return (await listDeployRequests(ctx)).find(r => r.id === id) || null
}

const target = (g: Guest) => ({ name: g.name, vmid: g.vmid, type: g.type === "lxc" ? "container" : "vm", cluster: g.cluster, node: g.node, status: g.status, ha: g.hastate || undefined })
const needConfirm = (ctx: ToolCtx) => t(ctx)(
  "아직 아무것도 바꾸지 않았습니다. 위 내용을 사용자에게 보여 주고, 사용자가 분명히 승인하면 같은 인자에 confirm=true 를 붙여 다시 호출하세요.",
  "Nothing was changed yet. Show this to the user and call again with the same arguments plus confirm=true only after the user clearly approves.")

const ACTIONS: Record<string, { perm: string; ko: string; en: string; needRunning: boolean }> = {
  start: { perm: PERMISSIONS.VM_START, ko: "시작", en: "start", needRunning: false },
  shutdown: { perm: PERMISSIONS.VM_STOP, ko: "정상 종료(게스트 OS 종료)", en: "graceful shutdown", needRunning: true },
  stop: { perm: PERMISSIONS.VM_STOP, ko: "강제 끄기(전원 차단 — 저장 안 된 데이터가 사라질 수 있음)", en: "hard stop (power off — unsaved data may be lost)", needRunning: true },
  reboot: { perm: PERMISSIONS.VM_RESTART, ko: "재시작", en: "reboot", needRunning: true },
}

const GUEST_PARAMS = {
  vmid: { type: "integer", description: "VM ID (이름보다 우선)" },
  name: { type: "string", description: "VM 이름 (정확히)" },
  confirm: { type: "boolean", description: "사용자가 승인한 뒤에만 true. 없으면 미리보기만" },
}

export const OPS_TOOLS: ToolDef[] = [
  {
    name: "vm_power",
    scopes: ["vm:operate"],
    description: "VM·컨테이너 전원: start(시작) · shutdown(정상 종료) · stop(강제 끄기) · reboot(재시작). 관리자만. 먼저 confirm 없이 불러 대상·영향을 보여 주고, 사용자가 승인하면 confirm=true 로 다시 호출. 삭제는 할 수 없음.",
    parameters: { type: "object", properties: { ...GUEST_PARAMS, action: { type: "string", enum: ["start", "shutdown", "stop", "reboot"] } }, required: ["action"] },
    label: (a, en) => `${en ? "VM power" : "VM 전원"} ${a?.action || ""} (${a?.vmid ?? a?.name ?? "?"})${a?.confirm ? "" : en ? " — preview" : " — 미리보기"}`,
    run: async (ctx, a) => {
      const tt = t(ctx)
      const blocked = await guardOps(ctx)
      if (blocked) return blocked
      const act = ACTIONS[a?.action]
      if (!act) return { error: tt("action 은 start·shutdown·stop·reboot 중 하나", "action must be start, shutdown, stop or reboot") }
      const g = await findGuest(ctx, a)
      if ("error" in g) return g
      if (!(await canOn(ctx, g, act.perm))) return { error: tt(`이 VM 에 대한 권한(${act.perm})이 없습니다`, `No ${act.perm} permission on this VM`) }
      const running = g.status === "running"
      if (act.needRunning && !running) return { target: target(g), error: tt("VM 이 켜져 있지 않습니다", "The VM is not running") }
      if (!act.needRunning && running) return { target: target(g), error: tt("이미 켜져 있습니다", "Already running") }
      if (!a?.confirm) return { preview: true, target: target(g), action: tt(act.ko, act.en), next: needConfirm(ctx) }
      const upid = await pveFetch<any>(g.conn, `/nodes/${enc(g.node)}/${g.type}/${g.vmid}/status/${a.action}`, { method: "POST" }, T)
      const w = await waitTask(g.conn, upid, 120_000)
      await auditOp(ctx, g, `power.${a.action}`, w.ok, { upid })
      return { done: w.done, ok: w.ok, target: target(g), action: tt(act.ko, act.en), result: w.done ? (w.ok ? tt("완료", "done") : tt(`실패: ${w.status}`, `failed: ${w.status}`)) : tt("진행 중 (2분 넘게 걸림 — 잠시 뒤 상태 조회)", "still running (over 2 minutes — check the state later)") }
    },
  },
  {
    name: "vm_snapshot",
    scopes: ["vm:operate"],
    description: "VM·컨테이너 스냅숏 만들기 (작업 전 보호용). 관리자만. 스냅숏 삭제·되돌리기는 하지 않음. 먼저 confirm 없이 불러 미리보기 → 사용자가 승인하면 confirm=true.",
    parameters: { type: "object", properties: { ...GUEST_PARAMS, snapshot_name: { type: "string", description: "영문으로 시작, 영문·숫자·_- 40자 이내 (생략하면 moavi-날짜시각)" }, description: { type: "string" }, include_ram: { type: "boolean", description: "메모리 상태 포함 (켜진 VM 만, 시간이 더 걸림)" } } },
    label: (a, en) => `${en ? "Snapshot" : "스냅숏"} (${a?.vmid ?? a?.name ?? "?"})${a?.confirm ? "" : en ? " — preview" : " — 미리보기"}`,
    run: async (ctx, a) => {
      const tt = t(ctx)
      const blocked = await guardOps(ctx)
      if (blocked) return blocked
      const g = await findGuest(ctx, a)
      if ("error" in g) return g
      if (!(await canOn(ctx, g, PERMISSIONS.VM_SNAPSHOT))) return { error: tt("이 VM 에 대한 스냅숏 권한이 없습니다", "No snapshot permission on this VM") }
      const d = new Date()
      const p2 = (n: number) => String(n).padStart(2, "0")
      const snap = String(a?.snapshot_name || `moavi-${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}-${p2(d.getHours())}${p2(d.getMinutes())}`)
      if (!/^[A-Za-z][A-Za-z0-9_-]{1,39}$/.test(snap)) return { error: tt("스냅숏 이름은 영문으로 시작, 영문·숫자·_- 40자 이내", "Snapshot name: starts with a letter, letters/digits/_-, up to 40") }
      const ram = !!a?.include_ram && g.type === "qemu" && g.status === "running"
      if (!a?.confirm) return { preview: true, target: target(g), snapshot: snap, include_ram: ram, next: needConfirm(ctx) }
      const upid = await pveFetch<any>(g.conn, `/nodes/${enc(g.node)}/${g.type}/${g.vmid}/snapshot`, {
        method: "POST", body: new URLSearchParams({ snapname: snap, ...(a?.description ? { description: String(a.description).slice(0, 200) } : {}), ...(ram ? { vmstate: "1" } : {}) }),
      }, T)
      const w = await waitTask(g.conn, upid, 180_000)
      await auditOp(ctx, g, "snapshot.create", w.ok, { snapshot: snap, upid })
      return { done: w.done, ok: w.ok, target: target(g), snapshot: snap, result: w.done ? (w.ok ? tt("완료", "done") : tt(`실패: ${w.status}`, `failed: ${w.status}`)) : tt("진행 중", "still running") }
    },
  },
  {
    name: "vm_migrate",
    scopes: ["vm:operate"],
    description: "VM·컨테이너를 같은 클러스터의 다른 노드로 이동 (켜진 VM 은 온라인 이동, 컨테이너는 재시작 이동, 로컬 디스크도 함께). 관리자만. 먼저 confirm 없이 불러 대상 노드 여유를 보여 주고, 승인하면 confirm=true.",
    parameters: { type: "object", properties: { ...GUEST_PARAMS, target_node: { type: "string", description: "옮길 노드 이름" } }, required: ["target_node"] },
    label: (a, en) => `${en ? "Migrate" : "이동"} (${a?.vmid ?? a?.name ?? "?"} → ${a?.target_node || "?"})${a?.confirm ? "" : en ? " — preview" : " — 미리보기"}`,
    run: async (ctx, a) => {
      const tt = t(ctx)
      const blocked = await guardOps(ctx)
      if (blocked) return blocked
      const g = await findGuest(ctx, a)
      if ("error" in g) return g
      if (!(await canOn(ctx, g, PERMISSIONS.VM_MIGRATE))) return { error: tt("이 VM 에 대한 이동 권한이 없습니다", "No migrate permission on this VM") }
      const to = g.nodes.find(n => n.node === a?.target_node)
      if (!to) return { error: tt(`노드 '${a?.target_node}' 이(가) 이 클러스터(${g.cluster})에 없습니다`, `Node '${a?.target_node}' is not in cluster ${g.cluster}`) }
      if (to.node === g.node) return { error: tt("이미 그 노드에 있습니다", "Already on that node") }
      if (to.status !== "online") return { error: tt("대상 노드가 켜져 있지 않습니다", "The target node is not online") }
      const running = g.status === "running"
      const info = { from: g.node, to: to.node, to_mem_free_gib: Math.round(((to.maxmem || 0) - (to.mem || 0)) / GiB), to_cpu_pct: Math.round((to.cpu || 0) * 100), mode: running ? (g.type === "lxc" ? tt("재시작 이동 (잠시 멈춤)", "restart migration (brief downtime)") : tt("온라인 이동 (서비스 유지)", "online migration (no downtime)")) : tt("꺼진 상태로 이동", "offline migration") }
      if (!a?.confirm) return { preview: true, target: target(g), migration: info, next: needConfirm(ctx) }
      const body = g.type === "qemu"
        ? new URLSearchParams({ target: to.node, ...(running ? { online: "1" } : {}), "with-local-disks": "1" })
        : new URLSearchParams({ target: to.node, ...(running ? { restart: "1" } : {}) })
      const upid = await pveFetch<any>(g.conn, `/nodes/${enc(g.node)}/${g.type}/${g.vmid}/migrate`, { method: "POST", body }, T)
      const w = await waitTask(g.conn, upid, 120_000)
      await auditOp(ctx, g, "migrate", w.ok, { to: to.node, upid })
      return { done: w.done, ok: w.ok, target: target(g), migration: info, result: w.done ? (w.ok ? tt("완료", "done") : tt(`실패: ${w.status}`, `failed: ${w.status}`)) : tt("이동 중 (2분 넘게 걸림 — 작업 센터나 VM 상태로 확인)", "migrating (over 2 minutes — check the task center or VM state)") }
    },
  },
  {
    name: "deploy_approve",
    scopes: ["deploy:run"],
    description: "승인 대기 중인 VM 배포 요청을 승인하고 바로 실행 (deploy_request 로 만든 것). 관리자만. 먼저 confirm 없이 불러 계획을 보여 주고, 사용자가 분명히 승인하면 confirm=true. 대화로 승인할 때는 cloud-init 비밀번호를 넣지 않음 (SSH 키 또는 콘솔).",
    parameters: { type: "object", properties: { request_id: { type: "string" }, confirm: { type: "boolean" } }, required: ["request_id"] },
    label: (a, en) => `${en ? "Approve deployment" : "배포 승인"}${a?.confirm ? "" : en ? " — preview" : " — 미리보기"}`,
    run: async (ctx, a) => {
      const tt = t(ctx)
      const blocked = await guardOps(ctx)
      if (blocked) return blocked
      // 요청 목록·승인·실행은 MOAVI 엔진 (/moavi/deploy) — 관리자 여부는 guardOps 가 위에서 확인 → canApprove
      const r = await findDeployRequest(ctx, String(a?.request_id || ""))
      if (!r) return { error: tt("요청을 찾지 못했습니다", "Request not found") }
      if (r.status !== "pending") return { error: tt(`승인 대기 중이 아닙니다 (상태: ${r.status})`, `Not waiting for approval (state: ${r.status})`) }
      const plan = { cluster: r.spec.cluster, vms: r.placement.map((p: any) => ({ name: p.name, node: p.node, why: ctx.en ? p.reason.en : p.reason.ko })), cores: r.spec.cores, memory_gib: r.spec.memoryMiB / 1024, disk_gib: r.spec.diskGiB, ha: r.spec.ha, requested_by: r.createdBy.email || r.createdBy.userId }
      if (!a?.confirm) return { preview: true, request_id: r.id, plan, next: needConfirm(ctx) }
      // 대화로 승인할 때는 비밀번호 없이 (SSH 키 또는 콘솔) — 엔진이 승인 상태로 바꾸고 바로 실행
      await engineCall("POST", `/moavi/deploy?action=approve&id=${encodeURIComponent(r.id)}`, {}, {
        en: !!ctx.en,
        user: { userId: ctx.userId, ...(ctx.email ? { email: ctx.email } : {}) },
        canApprove: true,
        via: ctx.via || "ai",
        viaName: ctx.viaName,
      })
      await auditOp(ctx, null, "deploy.approve", true, { request_id: r.id, names: r.spec.names })
      return { started: true, request_id: r.id, plan, next: tt("실행을 시작했습니다. 1~3분 뒤 deploy_status 로 진행·결과(IP)를 확인하세요.", "Started. Check progress and IPs with deploy_status in 1-3 minutes.") }
    },
  },
  {
    name: "deploy_status",
    scopes: ["deploy:request"],
    description: "VM 배포 요청의 진행 상황·결과(노드·VM ID·IP). request_id 를 주지 않으면 최근 요청 5건.",
    parameters: { type: "object", properties: { request_id: { type: "string" } } },
    label: (_a, en) => (en ? "Deployment status" : "배포 진행 상황"),
    run: async (ctx, a) => {
      if (!(await hasPermission({ userId: ctx.userId, permission: PERMISSIONS.VM_CREATE, tenantId: ctx.tenantId }).catch(() => false))) {
        return { error: ctx.en ? "No permission to create VMs" : "VM 생성 권한이 없습니다" }
      }
      const view = (r: any) => ({
        request_id: r.id, status: r.status, cluster: r.spec.cluster, created: r.createdAt, requested_by: r.createdBy.email || r.createdBy.userId,
        results: r.results.map((x: any) => ({ name: x.name, node: x.node, vmid: x.vmid, status: x.status, ip: x.ip, note: x.error || (x.note ? (ctx.en ? x.note.en : x.note.ko) : undefined) })),
        last_log: r.log.slice(-5).map((l: any) => (ctx.en ? l.text.en : l.text.ko)),
      })
      if (a?.request_id) {
        const r = await findDeployRequest(ctx, String(a.request_id))
        return r ? view(r) : { error: ctx.en ? "Request not found" : "요청을 찾지 못했습니다" }
      }
      return { recent: (await listDeployRequests(ctx)).slice(0, 5).map(view) }
    },
  },
]
