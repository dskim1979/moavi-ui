/**
 * 웜 이관의 게스트 변환(virt-v2v-in-place)이 대상 노드에서 쓰는 임시 공간 — ProxCenter 1.6.1 수정을 MOAVI 구조에 맞춰 옮김.
 *
 * 변환은 스토리지가 아니라 노드 자체에 씁니다(qcow2 오버레이, virt-v2v·libguestfs 파일). 예전에는 /tmp 에 확인 없이 썼는데,
 * PVE 9 의 /tmp 는 메모리(tmpfs)라 차면 **원본을 끈 뒤에** virt-v2v 가 "No space left on device" 로 멈추고,
 * 손님은 VirtIO 드라이버 없이 부팅해 Windows 는 고정 IP 를 잃습니다.
 *
 * MOAVI 는 작업 폴더를 늘 디스크(/var/tmp)에 둡니다. 확인하는 것:
 * - /var/tmp 에 virt-v2v 용 2 GiB + 오버레이 3 GiB
 * - /tmp 가 꽉 차지 않음(64 MiB) — libguestfs·nbdkit 의 소켓·pid 파일
 */
import { executeSSH } from "@/lib/ssh/exec"
import type { SshTarget } from "@/lib/ssh/node-endpoint-core"

const MiB = 1024 ** 2
const GiB = 1024 ** 3

export const VIRT_V2V_HOST_BYTES = 2 * GiB
export const CONVERSION_OVERLAY_BYTES = 3 * GiB
export const NODE_TMP_MIN_BYTES = 64 * MiB

/** 변환 작업 폴더가 놓이는 곳 — 디스크 */
export const CONVERSION_BASE_DIR = "/var/tmp"

export interface ConversionSpace {
  ok: boolean
  /** 모자랄 때 그 폴더 */
  dir: "/var/tmp" | "/tmp"
  freeBytes: number
  requiredBytes: number
}

/** 두 폴더의 빈 공간을 `v2v-space=<폴더>,<바이트>` 로 찍는 한 줄 (읽기만) */
export function conversionSpaceCommand(): string {
  return `for d in /var/tmp /tmp; do df -P -B1 "$d" 2>/dev/null | awk -v d="$d" 'NR==2{print "v2v-space=" d "," $4}'; done`
}

/** 판정 — 두 폴더 중 하나라도 답이 없으면 undefined (모자란 것으로 보지 않음). overlays:false 는 오버레이를 스토리지에 두는 시험 */
export function conversionSpaceOf(output: string, opts: { overlays?: boolean } = {}): ConversionSpace | undefined {
  const free = new Map<string, number>()
  for (const token of output.split(/\s+/)) {
    const m = /^v2v-space=(\/var\/tmp|\/tmp),(\d+)$/.exec(token)
    if (m) free.set(m[1], Number(m[2]))
  }
  const varTmp = free.get("/var/tmp")
  const tmp = free.get("/tmp")
  if (varTmp === undefined || tmp === undefined) return undefined
  if (tmp < NODE_TMP_MIN_BYTES) return { ok: false, dir: "/tmp", freeBytes: tmp, requiredBytes: NODE_TMP_MIN_BYTES }
  const required = VIRT_V2V_HOST_BYTES + (opts.overlays === false ? 0 : CONVERSION_OVERLAY_BYTES)
  return { ok: varTmp >= required, dir: "/var/tmp", freeBytes: varTmp, requiredBytes: required }
}

const size = (bytes: number) => bytes >= GiB ? `${(bytes / GiB).toFixed(1)} GB` : `${Math.floor(bytes / MiB)} MB`

/** 작업 기록용 한 문장 (마침표 없음) */
export function describeSpaceShortage(s: ConversionSpace): string {
  return `${s.dir} on the target node has ${size(s.freeBytes)} free and the guest conversion needs ${size(s.requiredBytes)}`
}

/** 지금 노드에 물어봄 — 실패해도 던지지 않고 undefined (답이 없는 노드를 공간 부족으로 보지 않음) */
export async function probeConversionSpace(connectionId: string, nodeIp: SshTarget, opts: { overlays?: boolean } = {}): Promise<ConversionSpace | undefined> {
  const res = await executeSSH(connectionId, nodeIp, conversionSpaceCommand()).catch(() => null)
  return res?.success ? conversionSpaceOf(res.output || "", opts) : undefined
}
