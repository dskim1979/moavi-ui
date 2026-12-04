// MOAVI 다른 하이퍼바이저 통합 — VMware 제공자 (기존 vmware/monitor·actions 를 공통 틀에 맞춤)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/hv/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { readVmwareMonitor } from '../vmware/monitor'
import { listSnapshots, runVmAction } from '../vmware/actions'
import { withVmwareSession } from '../vmware/service'
import type { HvProvider } from './types'

export const vmwareProvider: HvProvider = {
  kind: 'vmware',
  label: 'VMware vSphere',
  capabilities: { clone: true, suspend: true, guestOps: true, replica: true },
  monitor: conn => withVmwareSession(conn, s => readVmwareMonitor(s)),
  snapshots: (conn, vmId) => withVmwareSession(conn, s => listSnapshots(s, vmId)),
  action: (conn, vmId, input, en) => withVmwareSession(conn, s => runVmAction(s, vmId, input, en)),
}
