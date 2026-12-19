import type { InventoryCluster } from '../types'

/** Totals of one connection, shown on both maps. */
export function computeClusterStats(conn: InventoryCluster) {
  const totalNodes = conn.nodes.length
  const totalVms = conn.nodes.reduce((sum, n) => sum + n.guests.length, 0)
  const runningVms = conn.nodes.reduce(
    (sum, n) => sum + n.guests.filter((g) => g.status === 'running').length,
    0
  )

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
