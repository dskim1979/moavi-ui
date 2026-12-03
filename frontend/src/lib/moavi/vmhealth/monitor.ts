// MOAVI VM 상태 감시 — 꺼진 VM 이 '관리자 종료'인지 '예기치 않은 종료'인지 구분 (settings 'moavi_vm_health', provider 테넌트)
//  1분마다 연결(클러스터)마다 세 번만 부름: /cluster/resources?type=vm (모든 VM 상태·CPU·메모리) + ?type=node (노드 CPU·메모리 — 관제판 표시용)
//   + /cluster/tasks (최근 작업 — 누가 언제 무엇을). /cluster/resources 는 PVE 가 캐시(pmxcfs)에서 바로 주는 가벼운 호출
//  → VM 마다 상태 API 를 부르지 않음 (PVE 부담 거의 없음), 화면 새로 고침은 이 결과만 읽음
//  판단: 실행 → 꺼짐으로 바뀌는 것을 본 순간
//    - 그 VM 의 종료·정지·이동·백업 작업 기록이 있으면 → 관리자 종료 (누가·언제)
//    - 없으면 → 예기치 않은 종료 (OS 안에서 끔, 프로세스 비정상 종료, 호스트 장애 등) → 위험 경보·메일
//  처음 볼 때 이미 꺼져 있던 VM: 작업 기록에 종료가 있으면 관리자 종료, 없으면 '꺼짐(이유 모름)' — 경보 없음
//  다시 켜지면 예기치 않은 종료 경보는 저절로 풀림. 노드가 꺼져 상태를 모르는 VM 은 판단하지 않음
//  살았는지·죽었는지 (실행 중인 QEMU VM):
//    게스트 에이전트를 켠 VM — 정해진 주기(기본 3분)마다 에이전트 ping (= qm guest cmd <VMID> ping)
//      이번 부팅 뒤 한 번이라도 응답한 VM 이 연속 2번 무응답 → 응답 없음(위험·메일), 실패 중에는 1분마다 다시 확인, 응답하면 회복
//      설정만 켜 있고 한 번도 응답하지 않음 = 에이전트 미동작(설치·서비스 확인) — 응답 없음으로 보지 않고 활동량으로 판단
//      켜진 지 3분 안은 묻지 않음 (에이전트가 뜨는 중)
//      에이전트를 켰는지는 VM 설정(/nodes/{node}/qemu/{vmid}/config)으로 1시간마다 확인해 기억
//      한 번에 클러스터당 ping 50회·설정 100회까지, 10개씩 동시에
//    에이전트가 없는 VM — VM 이 직접 하는 활동(보내는 트래픽·디스크 읽기·쓰기)이 몇 분째(기본 5분) 그대로면 응답 없음 의심(주의)
//      (들어오는 트래픽은 VM 이 멈춰도 늘 수 있어 뺌)
//  VM 별 설정(moavi_vm_health_cfg): 점검 중(경보·메일 없음, 화면에 '점검 중') · 감시 끄기(경보·메일·의심 판단 없음) · 의심 기준 분
//  점검 중: 게스트 OS 안에서 끄는 작업 등 관리자 작업 기록이 남지 않는 일을 하기 전에 직접 표시 — 자동 해제 시각(until)
//    (MOAVI·Proxmox 에서 끈·이동·백업한 것은 작업 기록으로 '관리자 종료' — 점검 중이 필요 없음)
//  원인 구분(예기치 않은 종료가 생겼을 때만, 한 번에 5대): 그 노드의 시스템 로그(/nodes/{노드}/syslog) 1회
//    → 메모리 부족 강제 종료(oom) · VM 프로세스 비정상 종료(crash) · 강제 종료 흔적 없음 = OS 안에서 종료로 추정(guest)
//  예기치 않은 재시작: 켜짐 → 켜짐인데 업타임이 지난 확인 뒤에 새로 시작됨 + 관리자 작업 없음 (HA 가 1분 안에 다시 켠 경우 등)
//    → 노드가 바뀌었으면 노드 장애로 HA 가 다른 노드에서 다시 켬, 아니면 로그로 원인 — 30분 동안 주의 경보 + 메일
//  다시 켜질 때 누가 켰는지(HA 포함) 기록 — HA 관리 VM 여부는 일이 생겼을 때만 /cluster/ha/resources 1회
//  경보는 하드웨어(BMC) 경보와 같은 길(종 메뉴·알림음·모니터링 > 경보, 확인·음소거·삭제)로 — api/v1/moavi/hardware/alerts
// 근거: Proxmox VE API — GET /cluster/resources, GET /cluster/tasks, (일이 생겼을 때만) GET /nodes/{node}/syslog, GET /cluster/ha/resources — 원제작자 코드 사용 안 함
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/vmhealth/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { getSetting, setSetting } from "@/lib/db/settings"
import { prisma as globalPrisma } from "@/lib/db/prisma"
import { pveFetch } from "@/lib/proxmox/client"
import { getConnectionById } from "@/lib/connections/getConnection"

const KEY = "moavi_vm_health"
const TENANT = "default"
const TICK_MS = 60_000
const T = { timeoutMs: 15_000 }
const EVENTS_KEEP = 300

/** 관리자가 VM 을 멈추게 하는 작업 종류 (종료·정지·일시 중지·이동·백업 정지 방식 등) */
const PLANNED = new Set(["qmstop", "qmshutdown", "qmsuspend", "qmpause", "qmreboot", "qmigrate", "qmmigrate", "hamigrate", "harelocate", "hastop",
  "vzstop", "vzshutdown", "vzsuspend", "vzmigrate", "vzdump", "qmclone", "qmrestore", "vzrestore", "qmtemplate", "qmmove", "qmdestroy", "vzdestroy"])

export type VmState = "running" | "admin-stop" | "unexpected-stop" | "stopped" | "hang-suspect" | "unresponsive"

export type VmHealth = {
  connId: string
  cluster: string
  vmid: number
  type: string
  node: string
  name: string
  state: VmState
  since: number          // 지금 상태가 된 시각 (ms) — 처음 볼 때 이미 꺼져 있었으면 작업 시각 또는 처음 본 시각
  by?: string            // 관리자 종료: 작업한 사용자
  task?: string          // 관리자 종료: 작업 종류
  duringBackup?: boolean // 노드 전체 백업(정지 방식) 중에 꺼짐 — 백업이 끝났는데도 꺼져 있으면 예기치 않은 종료로 바꿈
  io?: number            // 실행 중: 디스크·네트워크 누적값 합 (지난 확인과 비교)
  quietSince?: number    // 실행 중: 활동이 멈춘 것을 처음 본 시각
  agent?: "none" | "ok" | "fail" | "down"   // 마지막 에이전트 확인 결과 (down: 설정은 켰지만 이번 부팅 뒤 한 번도 응답 안 함)
  agentOn?: boolean      // VM 설정에서 게스트 에이전트를 켰는지
  agentCfgAt?: number    // 그 설정을 확인한 시각
  agentAt?: number       // 마지막 ping 시각
  agentFails?: number    // 연속 무응답 횟수
  agentFailSince?: number // 무응답이 시작된 시각
  agentOkAt?: number     // 마지막으로 응답한 시각
  cause?: StopCause      // 예기치 않은 종료의 원인 (로그로 판단)
  causeLine?: string     // 근거가 된 로그 한 줄
  restart?: { at: number; cause?: StopCause; from?: string; ha?: boolean; line?: string }   // 예기치 않은 재시작 (30분 동안 표시)
  uptime?: number        // 실행 중: 마지막으로 본 업타임(초)
  cpu?: number           // 실행 중: CPU 사용률 (0~1, 할당한 vCPU 기준) — /cluster/resources 값 그대로
  maxcpu?: number        // 할당한 vCPU 수
  mem?: number           // 실행 중: 메모리 사용량 (바이트)
  maxmem?: number        // 할당한 메모리 (바이트)
  seenAt: number         // 마지막으로 본 시각
}

export type StopCause = "guest" | "oom" | "crash" | "node-failure"
export const CAUSE_TEXT: Record<StopCause, { ko: string; en: string }> = {
  guest: { ko: "OS 안에서 종료(추정) — 강제 종료 흔적 없음", en: "shut down inside the guest OS (likely) — no sign of a forced kill" },
  oom: { ko: "호스트 메모리 부족으로 강제 종료", en: "killed by the host for lack of memory (OOM)" },
  crash: { ko: "VM 프로세스 비정상 종료", en: "VM process crashed" },
  "node-failure": { ko: "노드 장애 — HA 가 다른 노드에서 다시 켬", en: "node failure — HA restarted it on another node" },
}
const RESTART_SHOW_MS = 30 * 60_000

export type VmEvent = { at: number; key: string; name: string; vmid: number; node: string; cluster: string; kind: "unexpected-stop" | "admin-stop" | "started" | "hang-suspect" | "unresponsive" | "recovered" | "unexpected-restart" | "restarted"; by?: string; task?: string; cause?: StopCause; from?: string; ha?: boolean }

/** 노드 자원 — 관제판 노드 줄 표시용 (키 '<connId>:<node>') */
export type NodeUsage = { connId: string; cluster: string; node: string; status: string; cpu?: number; maxcpu?: number; mem?: number; maxmem?: number }

type State = { vms: Record<string, VmHealth>; events: VmEvent[]; nodes?: Record<string, NodeUsage>; lastRunAt?: number; running?: boolean; startedAt?: number; errors?: Record<string, string> }

export const vmKey = (connId: string, vmid: number | string) => `${connId}:${vmid}`

// ---------- VM 별 설정 ----------
const CFG_KEY = "moavi_vm_health_cfg"
export type VmCfg = { watch?: boolean; maintenance?: { by: string; at: number; note?: string; until?: number } | null }
export type VmHealthCfg = { suspectMinutes: number; agentMinutes: number; vms: Record<string, VmCfg> }
export type MaintInfo = { by: string; at: number; note?: string; until?: number }

export async function getVmHealthCfg(): Promise<VmHealthCfg> {
  const v = await getSetting<Partial<VmHealthCfg>>(CFG_KEY, TENANT).catch(() => null)
  const m = Number(v?.suspectMinutes)
  const a = Number(v?.agentMinutes)
  return {
    suspectMinutes: m >= 2 && m <= 120 ? m : 5,
    agentMinutes: a >= 1 && a <= 30 ? a : 3,
    vms: v?.vms && typeof v.vms === "object" ? v.vms : {},
  }
}

export async function saveVmHealthCfg(c: VmHealthCfg) {
  const now = Date.now()
  // 기본값과 같은 항목·해제 시각이 지난 점검 중은 지움
  const vms: Record<string, VmCfg> = {}
  for (const [k, v] of Object.entries(c.vms)) {
    const m = v.maintenance && (!v.maintenance.until || v.maintenance.until > now) ? v.maintenance : null
    if (v.watch === false || m) vms[k] = { ...(v.watch === false ? { watch: false } : {}), ...(m ? { maintenance: m } : {}) }
  }
  await setSetting(CFG_KEY, TENANT, { suspectMinutes: c.suspectMinutes, agentMinutes: c.agentMinutes, vms })
}

/** 지금 점검 중인지 (해제 시각이 지났으면 아님) */
export function maintenanceOf(cfg: VmHealthCfg, key: string, now: number): MaintInfo | null {
  const m = cfg.vms[key]?.maintenance
  return m && (!m.until || m.until > now) ? m : null
}

/** 경보·메일을 낼지 (점검 중·감시 끔이면 안 냄) */
export const quietVm = (cfg: VmHealthCfg, key: string, now: number) => !!maintenanceOf(cfg, key, now) || cfg.vms[key]?.watch === false

export async function readVmHealth(): Promise<State> {
  const v = await getSetting<State>(KEY, TENANT).catch(() => null)
  return { vms: v?.vms || {}, events: Array.isArray(v?.events) ? v!.events : [], nodes: v?.nodes || {}, lastRunAt: v?.lastRunAt, running: v?.running, startedAt: v?.startedAt, errors: v?.errors || {} }
}

async function save(s: State) {
  await setSetting(KEY, TENANT, s)
}

/** 이 VM 에 대한 관리자 작업 (from 이후에 끝났거나 아직 진행 중) — 가장 최근 것 */
function plannedTask(tasks: any[], vmid: number, node: string, fromSec: number) {
  let best: any = null
  for (const t of tasks) {
    if (!PLANNED.has(String(t.type))) continue
    const sameVm = String(t.id) === String(vmid) || (t.type === "vzdump" && !t.id && t.node === node)
    if (!sameVm) continue
    const end = Number(t.endtime) || 0
    if (end && end < fromSec) continue
    if (!best || Number(t.starttime) > Number(best.starttime)) best = t
  }
  return best
}

/** 10개씩 동시에 */
async function inChunks<X>(list: X[], fn: (x: X) => Promise<void>, size = 10) {
  for (let i = 0; i < list.length; i += size) await Promise.all(list.slice(i, i + size).map(x => fn(x).catch(() => {})))
}

/** 이 노드에서 진행 중인 노드 전체 백업(대상 VM 이 작업 id 에 없는 vzdump) */
const nodeBackupRunning = (tasks: any[], node: string) => tasks.some(t => t.type === "vzdump" && !t.id && t.node === node && !t.endtime)

const userOf = (t: any) => String(t?.user || "").replace(/@(pam|pve)$/, "") || undefined

/** 예기치 않은 종료 원인 — 그 노드의 시스템 로그(최근 1000줄)에서 이 VM 의 줄만 봄
 *  꺼진 채: 마지막 시작 뒤 / 이미 다시 켜짐(restarted): 그 전 시작과 마지막 시작 사이 */
async function stopCause(conn: any, node: string, vmid: number, restarted = false): Promise<{ cause: StopCause; line?: string } | null> {
  const lines = await pveFetch<any[]>(conn, `/nodes/${encodeURIComponent(node)}/syslog?limit=1000`, {}, T).catch(() => null)
  if (!Array.isArray(lines)) return null
  const id = String(vmid)
  const unit = new RegExp(`(?:[/ ]${id}\\.scope|pve-container@${id}\\b|\\b(?:VM|CT) ${id}\\b)`)
  const text = lines.map(l => String(l?.t ?? ""))
  const startRe = new RegExp(`Started[^\\n]*\\b${id}\\.scope|start VM ${id}\\b|starting CT ${id}\\b`)
  const starts = text.map((t, i) => (startRe.test(t) ? i : -1)).filter(i => i >= 0)
  const last = starts.length ? starts[starts.length - 1] : -1
  const [from, to] = restarted ? [starts.length > 1 ? starts[starts.length - 2] + 1 : 0, last >= 0 ? last : text.length] : [last + 1, text.length]
  const mine = text.slice(from, to).filter(t => unit.test(t))
  const oom = mine.find(t => /oom|out of memory/i.test(t))
  if (oom) return { cause: "oom", line: oom.slice(0, 240) }
  const crash = mine.find(t => /segfault|core.?dump|killed|signal|Failed with result|exited with (?:code|status) [1-9]/i.test(t))
  if (crash) return { cause: "crash", line: crash.slice(0, 240) }
  return { cause: "guest" }
}

async function notifyMail(ev: VmEvent, quiet?: (key: string) => boolean) {
  try {
    if (quiet && quiet(ev.key)) return
    const { getMonitorConfig, mailSettingsFor } = await import("@/lib/moavi/bmc/monitor")
    const { sendMail } = await import("@/lib/moavi/mail/smtp")
    const mail = await mailSettingsFor(await getMonitorConfig())
    if (!mail.available || !mail.enabled || !mail.smtp || !mail.recipients.length) return
    // VM 상태 화면은 모든 판 무료, 예기치 않은 종료를 메일로 알리는 것은 스탠다드부터 (라이선스 기능 alerts)
    if (!(await (await import("@/lib/auth/requireEnterprise")).hasServerFeature("alerts").catch(() => false))) return
    const when = new Date(ev.at).toLocaleString("ko-KR", { timeZone: "Asia/Seoul" })
    const what = ev.kind === "unresponsive" ? "응답 없음" : ev.kind === "unexpected-restart" ? "예기치 않은 재시작" : "예기치 않은 종료"
    const cause = ev.cause ? ` 원인: ${CAUSE_TEXT[ev.cause].ko}${ev.cause === "node-failure" && ev.from ? ` (${ev.from} → ${ev.node})` : ""}.` : ""
    const lead = ev.kind === "unresponsive" ? "실행 중이지만 게스트 에이전트가 연속으로 응답하지 않는 VM 이 있습니다 (OS 멈춤 의심)."
      : ev.kind === "unexpected-restart" ? `관리자 작업 없이 꺼졌다가 다시 켜진 VM 이 있습니다${ev.ha ? " (HA 가 다시 켬)" : ""}.${cause}`
      : `관리자 작업 없이 꺼진 VM 이 있습니다.${cause}`
    const subject = `[MOAVI] VM ${what} — ${ev.name} (${ev.vmid})`
    const text = `${lead}\n\nVM: ${ev.name} (${ev.vmid})\n클러스터·노드: ${ev.cluster} / ${ev.node}\n시각: ${when}\n\nOS 안에서 종료했거나, 프로세스가 비정상 종료됐거나, 호스트 장애일 수 있습니다. MOAVI 인벤토리와 노드 로그를 확인해 주세요.`
    const html = `<p>${lead}</p><table border="1" cellpadding="4" cellspacing="0"><tr><th align="left">VM</th><td>${ev.name} (${ev.vmid})</td></tr><tr><th align="left">클러스터·노드</th><td>${ev.cluster} / ${ev.node}</td></tr><tr><th align="left">시각</th><td>${when}</td></tr></table><p>OS 안에서 종료했거나, 프로세스가 비정상 종료됐거나, 호스트 장애일 수 있습니다. MOAVI 인벤토리와 노드 로그를 확인해 주세요.</p>`
    await sendMail(mail.smtp, mail.recipients, subject, html, text)
  } catch (e: any) {
    console.error("[moavi] VM health mail failed:", String(e?.message || e))
  }
}

/** 한 번 감시 — 모든 PVE 연결 */
export async function runVmHealth() {
  const st = await readVmHealth()
  const now = Date.now()
  st.running = true
  st.startedAt = now
  await save(st).catch(() => {})
  const next: Record<string, VmHealth> = {}
  const nodes: Record<string, NodeUsage> = {}
  const newEvents: VmEvent[] = []
  const errors: Record<string, string> = {}
  const cfg = await getVmHealthCfg()
  const quiet = (key: string) => quietVm(cfg, key, now)
  let causeBudget = 5    // 한 번에 시스템 로그를 읽을 VM 수
  const conns = ((await (globalPrisma as any).connection.findMany({ select: { id: true, name: true, type: true, tenantId: true } }).catch(() => [])) as any[])
    .filter(c => c.type === "pve")

  for (const c of conns) {
    let res: any[] = [], tasks: any[] = [], nodeRes: any[] = []
    let conn: any = null
    try {
      conn = await getConnectionById(c.id, c.tenantId ?? undefined)
      ;[res, tasks, nodeRes] = await Promise.all([
        pveFetch<any[]>(conn, "/cluster/resources?type=vm", {}, T).then(r => r || []),
        pveFetch<any[]>(conn, "/cluster/tasks", {}, T).then(r => r || []).catch(() => []),
        pveFetch<any[]>(conn, "/cluster/resources?type=node", {}, T).then(r => r || []).catch(() => []),
      ])
    } catch (e: any) {
      errors[c.id] = String(e?.message || e).slice(0, 200)
      // 연결을 못 읽으면 이전 상태를 그대로 둠 (모름 ≠ 꺼짐)
      for (const [k, v] of Object.entries(st.vms)) if (v.connId === c.id) next[k] = v
      for (const [k, v] of Object.entries(st.nodes || {})) if (v.connId === c.id) nodes[k] = v
      continue
    }
    for (const n of nodeRes) {
      if (n?.type !== "node" || !n.node) continue
      const online = n.status === "online"
      nodes[`${c.id}:${n.node}`] = {
        connId: c.id, cluster: c.name, node: String(n.node), status: String(n.status || "unknown"),
        ...(online ? { cpu: Number(n.cpu) || 0, maxcpu: Number(n.maxcpu) || undefined, mem: Number(n.mem) || 0, maxmem: Number(n.maxmem) || undefined } : {}),
      }
    }
    // 일이 생겼을 때만 부름 — HA 관리 VM 목록(이 실행에서 한 번), 종료 원인(로그)
    let haSet: Set<string> | null = null
    const isHa = async (type: string, vmid: number) => {
      if (!haSet) haSet = new Set(((await pveFetch<any[]>(conn, "/cluster/ha/resources", {}, T).catch(() => [])) || []).map((x: any) => String(x?.sid)))
      return haSet.has(`${type === "lxc" ? "ct" : "vm"}:${vmid}`)
    }
    const causeOf = async (node: string, vmid: number, restarted = false) => (causeBudget-- > 0 ? stopCause(conn, node, vmid, restarted) : null)
    /** 이 VM 을 켠 작업 (from 이후) — HA 관리 VM 을 root 가 켰으면 HA */
    const starterOf = async (r: any, fromSec: number) => {
      const t = tasks.filter(x => String(x.id) === String(r.vmid) && /^(qmstart|vzstart|hastart)$/.test(String(x.type)) && Number(x.starttime) >= fromSec)
        .sort((a, b) => Number(b.starttime) - Number(a.starttime))
      const user = t.find(x => x.type === "hastart") || t[0]
      const ha = await isHa(r.type, Number(r.vmid))
      if (ha && (!user || (user.type !== "hastart" && /^root@pam$/.test(String(user.user))))) return { by: "HA", ha: true }
      return { by: userOf(user), ha }
    }
    // 게스트 에이전트: 설정 확인(1시간마다)·ping(주기마다) 을 먼저 모아 10개씩 동시에
    const agentCfg = new Map<string, boolean>()
    const agentPing = new Map<string, boolean>()
    {
      const running = res.filter(r => r.type === "qemu" && !r.template && r.status === "running")
      const vmPath = (r: any) => `/nodes/${encodeURIComponent(r.node)}/qemu/${r.vmid}`
      const needCfg = running.filter(r => { const p = st.vms[vmKey(c.id, r.vmid)]; return !p?.agentCfgAt || now - p.agentCfgAt > 3600_000 }).slice(0, 100)
      await inChunks(needCfg, async r => {
        const vc = await pveFetch<any>(conn, `${vmPath(r)}/config`, {}, T).catch(() => null)
        if (vc) agentCfg.set(vmKey(c.id, r.vmid), /^(1|enabled=1)/.test(String(vc?.agent ?? "")))
      })
      const due = running.filter(r => {
        const k = vmKey(c.id, r.vmid)
        const p = st.vms[k]
        const on = agentCfg.has(k) ? agentCfg.get(k) : p?.agentOn
        if (!on || quiet(k) || (Number(r.uptime) || 0) < 180) return false
        // 응답하던 VM 이 실패 중이면 1분마다 다시, 그 밖(정상·에이전트 미동작)은 주기마다
        return !p?.agentAt || (p.agentFails && p.agent !== "down" ? now - p.agentAt >= 50_000 : now - p.agentAt >= cfg.agentMinutes * 60_000 - 10_000)
      }).sort((a, b) => (st.vms[vmKey(c.id, a.vmid)]?.agentAt || 0) - (st.vms[vmKey(c.id, b.vmid)]?.agentAt || 0)).slice(0, 50)
      await inChunks(due, async r => {
        const ok = await pveFetch<any>(conn, `${vmPath(r)}/agent/ping`, { method: "POST" }, { timeoutMs: 10_000 }).then(() => true).catch(() => false)
        agentPing.set(vmKey(c.id, r.vmid), ok)
      })
    }
    for (const r of res) {
      if ((r.type !== "qemu" && r.type !== "lxc") || r.template) continue
      const key = vmKey(c.id, r.vmid)
      const prev = st.vms[key]
      const base = { connId: c.id, cluster: c.name, vmid: Number(r.vmid), type: r.type, node: r.node, name: String(r.name || r.vmid), seenAt: now }
      const status = String(r.status || "unknown")
      if (status === "running") {
        const ev0 = { key, name: base.name, vmid: base.vmid, node: base.node, cluster: c.name }
        const wasUp = prev?.state === "running" || prev?.state === "hang-suspect" || prev?.state === "unresponsive"
        if (prev && !wasUp) {
          // 다시 켜짐 — 예기치 않은 종료 뒤면 누가 켰는지(HA 포함)
          const st0 = prev.state === "unexpected-stop" ? await starterOf(r, Math.floor(prev.since / 1000) - 60) : null
          newEvents.push({ at: now, ...ev0, kind: "started", ...(st0?.by ? { by: st0.by } : {}), ...(st0?.ha ? { ha: true } : {}) })
        }
        // 켜짐 → 켜짐인데 업타임이 지난 확인 뒤에 새로 시작됨 = 그 사이 꺼졌다 켜짐 (10분 안에 본 것만)
        const upSec = Number(r.uptime) || 0
        const gapSec = prev ? (now - prev.seenAt) / 1000 : 0
        let restart = prev?.restart && now - prev.restart.at < RESTART_SHOW_MS ? prev.restart : undefined
        if (wasUp && prev && gapSec < 600 && upSec > 0 && upSec < gapSec - 2) {
          const t = plannedTask(tasks, base.vmid, prev.node, Math.floor(prev.seenAt / 1000) - 120)
          if (t) {
            newEvents.push({ at: now, ...ev0, kind: "restarted", by: userOf(t), task: t.type })
          } else {
            const moved = prev.node && prev.node !== r.node
            const found = moved ? null : await causeOf(r.node, base.vmid, true)
            const ha = moved ? true : await isHa(r.type, base.vmid)
            restart = { at: now - upSec * 1000, cause: moved ? "node-failure" : found?.cause, from: moved ? prev.node : undefined, ha, line: found?.line }
            const ev: VmEvent = { at: restart.at, ...ev0, kind: "unexpected-restart", cause: restart.cause, from: restart.from, ha }
            newEvents.push(ev)
            await notifyMail(ev, quiet)
          }
        }
        // VM 이 직접 하는 활동: 보내는 트래픽·디스크 읽기·쓰기 (들어오는 트래픽은 멈춘 VM 에도 늘 수 있어 뺌)
        const io = (Number(r.netout) || 0) + (Number(r.diskread) || 0) + (Number(r.diskwrite) || 0)
        const active = !wasUp || prev?.io === undefined || io !== prev.io
        const quietSince = active ? undefined : prev?.quietSince || now
        let state: VmState = "running"
        const watched = r.type === "qemu" && !quiet(key)   // 컨테이너는 호스트 커널을 같이 써 OS 멈춤 판단에서 뺌
        // 게스트 에이전트
        const agentOn = agentCfg.has(key) ? agentCfg.get(key)! : r.type === "qemu" ? prev?.agentOn : false
        const agentCfgAt = agentCfg.has(key) ? now : prev?.agentCfgAt
        const pinged = agentPing.has(key)
        const pingOk = agentPing.get(key)
        const fresh = (!!prev && !wasUp) || (upSec > 0 && upSec < 180)   // 막 켜짐(꺼짐 → 켜짐, 업타임 3분 안) — 실패 기록을 이어 가지 않음
        const agentFails = !agentOn || fresh ? 0 : pinged ? (pingOk ? 0 : (prev?.agentFails || 0) + 1) : prev?.agentFails || 0
        const agentFailSince = agentFails ? (prev?.agentFails && !fresh ? prev.agentFailSince : now) : undefined
        const agentAt = pinged ? now : fresh ? undefined : prev?.agentAt
        // 응답 기록이 없는 이전 버전 상태: 설정을 처음 확인한 뒤 1분 넘게 지나서 무응답이 시작됐으면 그 사이엔 응답하고 있었음
        const legacyOkAt = prev && prev.agentOkAt === undefined && prev.agentFailSince && prev.agentCfgAt && prev.agentFailSince - prev.agentCfgAt > 90_000
          ? prev.agentFailSince - 1000 : undefined
        const agentOkAt = pinged && pingOk ? now : fresh ? undefined : prev?.agentOkAt ?? legacyOkAt
        // 이번 부팅 뒤 에이전트가 응답한 적이 있나 (없으면 설치 안 됨·서비스 꺼짐 — 멈춤으로 보지 않음)
        const aliveThisBoot = !!agentOkAt && (!upSec || agentOkAt >= now - upSec * 1000 - 60_000)
        const agent: VmHealth["agent"] = r.type !== "qemu" ? undefined
          : !agentOn ? (agentOn === false ? "none" : prev?.agent)
          : agentFails && !aliveThisBoot ? "down"
          : pinged ? (pingOk ? "ok" : "fail") : prev?.agent
        const byAgent = agentOn && aliveThisBoot
        if (watched && byAgent && agentFails >= 2) state = "unresponsive"
        else if (watched && !byAgent && quietSince && now - quietSince >= cfg.suspectMinutes * 60_000) state = "hang-suspect"
        if (state === "running" && (prev?.state === "hang-suspect" || prev?.state === "unresponsive")) newEvents.push({ at: now, ...ev0, kind: "recovered" })
        if (state !== prev?.state && (state === "hang-suspect" || state === "unresponsive")) {
          const ev: VmEvent = { at: now, ...ev0, kind: state }
          newEvents.push(ev)
          if (state === "unresponsive") await notifyMail(ev, quiet)
        }
        const since = state === prev?.state ? prev!.since
          : state === "unresponsive" ? agentFailSince || now
          : state === "hang-suspect" ? quietSince || now
          : wasUp && prev?.state === "running" ? prev.since : now
        next[key] = {
          ...base, state, since, io, quietSince, agent, agentOn, agentCfgAt, agentAt, agentFails, agentFailSince, agentOkAt, uptime: upSec,
          cpu: Number(r.cpu) || 0, maxcpu: Number(r.maxcpu) || undefined, mem: Number(r.mem) || 0, maxmem: Number(r.maxmem) || undefined,
          ...(restart ? { restart } : {}),
        }
        continue
      }
      if (status !== "stopped") {   // 노드가 꺼져 상태를 모름 등 — 판단하지 않고 이전 값 유지
        if (prev) next[key] = { ...prev, ...base, state: prev.state, since: prev.since }
        continue
      }
      if (prev && prev.state !== "running") {
        // 노드 전체 백업 중에 꺼졌던 VM: 그 백업이 끝났는데도 꺼져 있으면 예기치 않은 종료
        if (prev.duringBackup && !nodeBackupRunning(tasks, base.node)) {
          const found = await causeOf(base.node, base.vmid)
          next[key] = { ...base, state: "unexpected-stop", since: now, cause: found?.cause, causeLine: found?.line }
          const ev: VmEvent = { at: now, key, name: base.name, vmid: base.vmid, node: base.node, cluster: c.name, kind: "unexpected-stop", cause: found?.cause }
          newEvents.push(ev)
          await notifyMail(ev, quiet)
          continue
        }
        next[key] = { ...prev, ...base, state: prev.state, since: prev.since }
        continue
      }
      if (prev?.state === "running") {
        // 실행 → 꺼짐을 지금 봄: 지난 확인 2분 전부터 끝난(또는 진행 중) 관리자 작업이 있나
        const t = plannedTask(tasks, base.vmid, base.node, Math.floor(prev.seenAt / 1000) - 120)
        if (t) {
          const at = (Number(t.endtime) || Number(t.starttime)) * 1000 || now
          next[key] = { ...base, state: "admin-stop", since: at, by: userOf(t), task: t.type, duringBackup: t.type === "vzdump" && !t.id }
          newEvents.push({ at, key, name: base.name, vmid: base.vmid, node: base.node, cluster: c.name, kind: "admin-stop", by: userOf(t), task: t.type })
        } else {
          const found = await causeOf(base.node, base.vmid)
          next[key] = { ...base, state: "unexpected-stop", since: now, cause: found?.cause, causeLine: found?.line }
          const ev: VmEvent = { at: now, key, name: base.name, vmid: base.vmid, node: base.node, cluster: c.name, kind: "unexpected-stop", cause: found?.cause }
          newEvents.push(ev)
          await notifyMail(ev, quiet)
        }
        continue
      }
      // 처음 봄 + 이미 꺼짐: 남아 있는 작업 기록에 종료가 있으면 관리자 종료, 없으면 이유 모름 (경보 없음)
      const t = plannedTask(tasks, base.vmid, base.node, 0)
      next[key] = t
        ? { ...base, state: "admin-stop", since: (Number(t.endtime) || Number(t.starttime)) * 1000 || now, by: userOf(t), task: t.type }
        : { ...base, state: "stopped", since: now }
    }
  }
  const fresh = await readVmHealth()   // 실행 중 다른 변경(확인 등)은 없지만 events 는 최신을 기준으로
  await save({
    vms: next,
    nodes,
    events: [...newEvents, ...fresh.events].slice(0, EVENTS_KEEP),
    lastRunAt: Date.now(),
    running: false,
    errors,
  })
  return { vms: Object.keys(next).length, events: newEvents.length }
}

/** 서버 시작 때 한 번 — 1분마다 감시 */
export function startMoaviVmHealthMonitor() {
  const g = globalThis as any
  if (g.__moaviVmHealth) return
  g.__moaviVmHealth = setInterval(async () => {
    try {
      const st = await readVmHealth()
      if (st.running && st.startedAt && Date.now() - st.startedAt < 5 * 60_000) return
      await runVmHealth()
    } catch (e) {
      console.error("[moavi] VM health monitor failed:", e)
    }
  }, TICK_MS)
  g.__moaviVmHealth.unref?.()
  const first = setTimeout(() => { runVmHealth().catch(() => {}) }, 20_000)
  first.unref?.()
}

/** 종 메뉴·알림음·경보 화면용 — 예기치 않은 종료 (하드웨어 경보와 같은 모양, bmcId 'vmh-…') */
const ALERT_TEXT: Record<string, { sev: "crit" | "warn"; ko: string; en: string }> = {
  "unexpected-stop": { sev: "crit", ko: "관리자 작업 없이 꺼짐", en: "stopped without an administrator action" },
  unresponsive: { sev: "crit", ko: "응답 없음 (게스트 에이전트 연속 무응답)", en: "not responding (guest agent silent)" },
  "hang-suspect": { sev: "warn", ko: "응답 없음 의심 (몇 분째 디스크·네트워크 활동 없음, 게스트 에이전트로 확인 불가)", en: "possibly hung (no disk or network activity for minutes, cannot confirm with guest agent)" },
}

export async function moaviVmHealthAlerts(en: boolean) {
  const st = await readVmHealth()
  const cfg = await getVmHealthCfg()
  const now = Date.now()
  const out: any[] = []
  const fmt = (ms: number) => new Date(ms).toLocaleString(en ? "en-US" : "ko-KR", { timeZone: "Asia/Seoul", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })
  const causeOf = (c?: StopCause, from?: string, node?: string) => (c ? ` (${en ? CAUSE_TEXT[c].en : CAUSE_TEXT[c].ko}${c === "node-failure" && from ? ` ${from} → ${node}` : ""})` : "")
  const one = (v: VmHealth, metric: string, sev: "crit" | "warn", text: string, at: number) => ({
    severity: sev,
    message: `[VM] ${v.name} (${v.vmid}): ${text} — ${fmt(at)}`,
    source: v.name,
    sourceType: "vm",
    entityType: "node",
    entityId: v.node,
    entityName: v.node,
    connId: v.connId,
    metric,
    time: new Date(at).toISOString(),
    bmcId: `vmh-${v.connId}-${v.vmid}`,
    vm: { vmid: v.vmid, type: v.type, node: v.node, connId: v.connId, cluster: v.cluster },
  })
  for (const v of Object.values(st.vms)) {
    if (quietVm(cfg, vmKey(v.connId, v.vmid), now)) continue
    const a = ALERT_TEXT[v.state]
    if (a) out.push(one(v, `vm:${v.state}`, a.sev, (en ? a.en : a.ko) + (v.state === "unexpected-stop" ? causeOf(v.cause) : ""), v.since))
    else if (v.restart && now - v.restart.at < RESTART_SHOW_MS)
      out.push(one(v, "vm:unexpected-restart", "warn", (en ? "restarted without an administrator action" : "관리자 작업 없이 꺼졌다가 다시 켜짐") + (v.restart.ha && v.restart.cause !== "node-failure" ? (en ? " by HA" : " — HA 가 다시 켬") : "") + causeOf(v.restart.cause, v.restart.from, v.node), v.restart.at))
  }
  return out
}
