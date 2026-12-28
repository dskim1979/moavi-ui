/**
 * 웜 이관이 원본을 끄기 직전의 마지막 확인 — 대상 노드에 게스트 변환할 공간이 아직 있는가 (conversion-space.ts).
 * ProxCenter 1.6.1 수정을 MOAVI 구조에 맞춰 옮김.
 *
 * 복제는 며칠 돌다가 전환할 수 있어서 그 사이 노드 임시 폴더가 찰 수 있습니다. 원본을 끈 뒤에 알면 VirtIO 드라이버와
 * Windows 고정 IP 를 잃지만, 여기서 알면 원본은 켠 채 복제를 이어 가면 그만입니다.
 */
import { prisma } from "@/lib/db/prisma"
import type { SshTarget } from "@/lib/ssh/node-endpoint-core"

import { describeSpaceShortage, probeConversionSpace } from "./conversion-space"
import { appendLog, isCancelled, isCutoverRequested, withdrawWarmCutover } from "./job-control"
import { resolveSyncIntervalSec } from "./sync-interval-source"

export interface CutoverSpaceGate {
  /** 모자란 것 한 문장, 괜찮으면 null */
  shortage: () => Promise<string | null>
  /** 복사 시작 때 미리 경고 (복사는 그대로 진행) */
  warnBeforeCopy: () => Promise<void>
  /**
   * 지금 전환해도 되는가. 안 되면 호출한 쪽은 복제 패스를 이어 감.
   * - 운영자가 누른 전환: 요청을 거둠 (공간이 생긴 몇 시간 뒤 운영자가 고른 시간 밖에서 원본이 꺼지지 않게)
   * - 엔진이 정한 자동 전환: 공간이 생기거나 동기화 주기 한 번이 지날 때까지 기다림
   */
  mayCutOver: (by: "operator" | "engine") => Promise<boolean>
}

const RECHECK_MS = 30_000

export function createCutoverSpaceGate(a: {
  jobId: string
  connectionId: string
  nodeIp: SshTarget
  /** 지금 고른 변환 여부 — 변환하지 않으면 노드 공간은 필요 없음 */
  wantsConversion: () => Promise<boolean>
  syncIntervalSec?: number
  sourceConnectionId: string
  sleep?: (ms: number) => Promise<void>
}): CutoverSpaceGate {
  let holdLogged = false
  const sleep = a.sleep ?? ((ms: number) => new Promise<void>(r => setTimeout(r, ms)))

  const shortage = async (): Promise<string | null> => {
    if (!(await a.wantsConversion())) return null
    const space = await probeConversionSpace(a.connectionId, a.nodeIp)
    return space && !space.ok ? describeSpaceShortage(space) : null
  }

  const warnBeforeCopy = async (): Promise<void> => {
    const short = await shortage()
    if (short) await appendLog(a.jobId, `${short}. The copy starts anyway, but the cutover will not stop the source VM until there is room there`, "warn")
  }

  const mayCutOver = async (by: "operator" | "engine"): Promise<boolean> => {
    const short = await shortage()
    if (!short) return true
    if (by === "operator" || isCutoverRequested(a.jobId)) {
      await withdrawWarmCutover(a.jobId, prisma)
      await appendLog(a.jobId, `Cutover not started: ${short}. The source VM stays on and the replication goes on. Free up space there and click "Cutover now" again, or clear the guest conversion in that dialog`, "warn")
      return false
    }
    if (!holdLogged) {
      holdLogged = true
      await appendLog(a.jobId, `Cutover on hold: ${short}. The source VM stays on and the replication goes on. The cutover starts by itself once there is room; to go on without the guest conversion, click "Cutover now" and clear it there`, "warn")
    }
    // 동기화 주기 한 번까지 30초마다 다시 봄 — 공간이 생기면 바로 다음 패스로
    const until = Date.now() + (await resolveSyncIntervalSec(a.syncIntervalSec, a.sourceConnectionId)) * 1000
    while (Date.now() < until) {
      if (isCancelled(a.jobId)) throw new Error("Migration cancelled")
      if (isCutoverRequested(a.jobId)) break
      await sleep(Math.min(RECHECK_MS, Math.max(1, until - Date.now())))
      if (!(await shortage())) break
    }
    return false
  }

  return { shortage, warnBeforeCopy, mayCutOver }
}
