import type { PCTask, PCTaskStatus } from "@/contexts/ProxCenterTasksContext"
import { isIdleReplica, type MigrationStepInput } from "./activeMigrations"
import type { SharedTask } from "./sharedTask"

export interface MergedPCTask extends PCTask {
  shared?: boolean
  readOnly?: boolean
  rawStatus?: string
  startedByName?: string
  jobId?: string
  /** Remix icon class, set by rows that carry their own job-type icon. */
  icon?: string
  /** Task Center job (rolling update, DRS, replication, Site Recovery). */
  orchestrator?: boolean
  /** Source host and batch of a shared migration row: what reopens its dialog. */
  sourceConnectionId?: string
  batchId?: string | null
  /** Step of a shared migration row, read by migrationStepText: `detail` stays the raw step. */
  migrationStep?: MigrationStepInput
  /** What the cancel confirmation of a shared migration row offers (remove the copy of a warm run). */
  migrationType?: string | null
  targetVmid?: number | null
  /** MOAVI: Proxmox 로 복제 작업 — 누르면 이관 팝업이 아니라 그 VM 의 'Proxmox 복제' 탭 */
  replica?: boolean
  sourceVmId?: string
}

function statusFor(raw: string): PCTaskStatus {
  if (raw === "completed") return "done"
  if (raw === "failed" || raw === "cancelled") return "error"
  return "running"
}

function mapServerTask(st: SharedTask): MergedPCTask {
  return {
    id: `migration-${st.id}`,
    type: "generic",
    label: st.label,
    detail: st.currentStep ?? undefined,
    progress: st.progress,
    status: statusFor(st.status),
    error: st.error ?? undefined,
    createdAt: Date.parse(st.createdAt),
    shared: true,
    readOnly: !st.isMine,
    rawStatus: st.status,
    startedByName: st.createdByName,
    jobId: st.id,
    sourceConnectionId: st.sourceConnectionId,
    batchId: st.batchId,
    migrationStep: { status: st.status, currentStep: st.currentStep, cutoverMode: st.cutoverMode, projectedDowntimeSec: st.projectedDowntimeSec },
    migrationType: st.migrationType,
    targetVmid: st.targetVmid,
    replica: st.replica === true,
    sourceVmId: st.sourceVmId,
  }
}

/**
 * Merge per-session local ProxCenter tasks with server-sourced shared
 * migration tasks. Dedup by id (`migration-<jobId>`):
 *  - a terminal server row always wins (never masked by a stale local row);
 *  - over an active server row, a still-running local row wins to preserve the
 *    initiator's restore/interactivity; an interrupted/errored local row loses.
 */
export function mergeSharedTasks(localTasks: PCTask[], serverTasks: SharedTask[]): MergedPCTask[] {
  const byId = new Map<string, MergedPCTask>()

  for (const st of serverTasks) {
    if (isIdleReplica(st)) continue // MOAVI: 다음 예약을 기다리는 복제는 '실행 중'이 아님
    const row = mapServerTask(st)
    byId.set(row.id, row)
  }

  for (const lt of localTasks) {
    const server = byId.get(lt.id)
    if (!server) {
      byId.set(lt.id, lt)
      continue
    }
    const serverActive = server.status === "running"
    if (serverActive && lt.status === "running") {
      byId.set(lt.id, lt) // local interactive row wins over an active server row
    }
    // otherwise keep the server row (terminal server, or non-running local)
  }

  return sortPcTasks([...byId.values()])
}

/** Running first, then most recent first. Exported so rows merged in from
 *  another source (orchestratorTaskRows) sort exactly the same way. */
export function sortPcTasks(rows: MergedPCTask[]): MergedPCTask[] {
  return [...rows].sort((a, b) => {
    const ar = a.status === "running" ? 0 : 1
    const br = b.status === "running" ? 0 : 1
    if (ar !== br) return ar - br
    return b.createdAt - a.createdAt
  })
}
