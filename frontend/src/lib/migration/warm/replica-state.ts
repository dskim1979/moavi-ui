// MOAVI: Proxmox 로 복제 — 복제 상태의 모양과 '예비본이 있는가' (가벼운 모듈: orphan-sweep 이 씀)
// 이 파일은 MOAVI 가 더한 것 (frontend 에 직접, overlay 아님).

import type { EsxiVmConfig } from "@/lib/vmware/soap"
import type { RecoveryPoint } from "./recovery-points"

export type ReplicaDisk = { deviceKey: number; volumeId: string; storage: string; bus?: string; options?: Record<string, any>; changeId: string; capacityBytes: number }

export type ReplicaState = {
  version: 1
  targetVmid: number
  disks: ReplicaDisk[]
  /** 어느 엔진의 복제인지 (없으면 vmware) */
  engine?: "vmware" | "xcpng"
  /** 원본 VM 구성 (남긴 디스크만) — 장애 시 켜기가 원본 없이 Proxmox VM 을 꾸미는 데 씀 (VMware: EsxiVmConfig, XCP-ng: XoVmConfig) */
  vmConfig: EsxiVmConfig | any
  /** XCP-ng: 다음 차이의 기준이 되는 스냅샷 (풀에 남겨 둠) · 우리가 켠 CBT 의 VDI */
  baselineSnapshotRef?: string
  cbtEnabledRefs?: string[]
  cbtEnabledByUs: boolean
  copyRateBytesPerSec?: number
  firstCopyAt?: string
  lastSyncAt?: string
  lastSyncBytes?: number
  passes?: number
  lastError?: string | null
  lastErrorAt?: string | null
  /** 최근 복제 결과 (새 것이 앞, 50개) — 화면·이벤트·알림이 읽음 */
  history?: ReplicaRun[]
  /** 복구 지점 (새 것이 앞) — 대상 저장소 스냅샷 (recovery-points.ts) */
  points?: RecoveryPoint[]
  /** RPO 목표를 넘겨 메일을 보낸 때 (다시 맞으면 지움) */
  rpoAlertAt?: string | null
}

/** 복제 한 번의 결과 */
export type ReplicaRun = { at: string; kind: "full" | "delta" | "failover" | "reprotect"; ok: boolean; bytes?: number; durationSec?: number; error?: string }
export const REPLICA_HISTORY_KEEP = 50

/** 예비본으로 쓸 수 있는 상태 (전체 복사가 한 번은 끝남) */
export const hasReplicaCopy = (c: Record<string, any> | null | undefined): boolean =>
  !!c && c.replica === true && !!c.replicaState && Array.isArray(c.replicaState.disks) && c.replicaState.disks.length > 0

/** 복제 작업들만 골라냄 (orphan-sweep 이 실패로 만들면 안 되는 것) */
export function isResumableReplica(config: unknown): boolean {
  return hasReplicaCopy(config as Record<string, any>) || isWaitingReplica(config)
}

/** 첫 복제를 예약 시각까지 기다리는 복제 (아직 복사한 것 없음) */
export function isWaitingReplica(config: unknown): boolean {
  const c = config as Record<string, any> | null
  return !!c && c.replica === true && !hasReplicaCopy(c) && typeof c.replicaStartAt === "string" && Number.isFinite(Date.parse(c.replicaStartAt))
}

/** XCP-ng 복제가 원본 풀에 기준 스냅샷이나 우리가 켠 CBT 를 아직 남겨 두었는지 (장애 전환 뒤 '원본 스냅샷 지우기') */
export function replicaHoldsSource(config: unknown): boolean {
  const st = (config as Record<string, any> | null | undefined)?.replicaState as ReplicaState | undefined
  return st?.engine === "xcpng" && (!!st.baselineSnapshotRef || !!st.cbtEnabledRefs?.length)
}
