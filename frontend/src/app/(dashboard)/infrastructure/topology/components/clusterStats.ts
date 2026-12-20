import type { InventoryCluster } from '../types'

/** Totals of one connection, shown on both maps. */
/** MOAVI: VM 만 (컨테이너·템플릿 제외) — 대시보드·관제 화면의 VM 수와 같은 기준 */
export const clusterVms = (conn: InventoryCluster) => conn.nodes.flatMap(n => n.guests).filter(g => g.type !== 'lxc' && !g.template)

export function computeClusterStats(conn: InventoryCluster) {
  const vms = clusterVms(conn)
  const totalNodes = conn.nodes.length
  const totalVms = vms.length
  const runningVms = vms.filter(g => g.status === 'running').length

  let cpuSum = 0
  let cpuCount = 0
  let memUsed = 0
  let memTotal = 0

  for (const node of conn.nodes) {
    if (node.cpu != null) {
      cpuSum += node.cpu
      cpuCount++
    }
    if (node.mem != null) memUsed += node.mem
    if (node.maxmem != null) memTotal += node.maxmem
  }

  const cpuPct = cpuCount > 0 ? Math.round((cpuSum / cpuCount) * 100) : 0
  const ramPct = memTotal > 0 ? Math.round((memUsed / memTotal) * 100) : 0

  return { totalNodes, totalVms, runningVms, cpuPct, ramPct }
}
