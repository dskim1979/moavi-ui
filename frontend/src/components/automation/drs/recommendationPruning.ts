// Pure helpers behind the DRS page's pending list: which recommendations it
// shows. A maintenance evacuation or an affinity rule violation is mandatory:
// always shown, never hidden for being one too many.
//
// The page never rejects a recommendation on its own (TTA-26-03298 #4): it
// used to reject the ones beyond maxPending and the ones whose source node had
// cooled down, 2-3 s after they appeared, so an operator approving one got
// "Recommendation is rejected", and the engine, taking it for a person's
// reject, kept the guest out of the recommendations for an hour. The engine
// caps the pending ones itself (capPending) and marks the outdated ones stale.

export interface PrunableRecommendation {
  id: string
  connection_id: string
  source_node: string
  maintenance_evacuation?: boolean
  rule_violation?: boolean
}

type ClusterMetrics = Record<string, { nodes?: { node: string; memory_usage: number }[] } | undefined>

/** A recommendation the page must never reject on its own. */
export const isMandatoryRecommendation = (rec: PrunableRecommendation): boolean =>
  !!(rec.maintenance_evacuation || rec.rule_violation)

/**
 * The recommendations kept per cluster, in their given order (best first):
 * every mandatory one, then the others while the cluster has fewer than
 * maxPending.
 */
export const keptRecommendations = <T extends PrunableRecommendation>(recs: T[], maxPending: number): T[] => {
  const mandatoryCount = new Map<string, number>()

  for (const rec of recs) {
    if (isMandatoryRecommendation(rec)) mandatoryCount.set(rec.connection_id, (mandatoryCount.get(rec.connection_id) ?? 0) + 1)
  }

  const kept = new Map<string, number>()

  return recs.filter(rec => {
    const cid = rec.connection_id
    const count = kept.get(cid) ?? 0

    if (!isMandatoryRecommendation(rec) && count + (mandatoryCount.get(cid) ?? 0) >= maxPending) return false
    if (!isMandatoryRecommendation(rec)) kept.set(cid, count + 1)

    return true
  })
}

/**
 * The load-balancing recommendations whose source node is no longer above
 * its cluster's average memory (2 points of tolerance). Never rejected for
 * it: the demo data is checked against it, so its recommendations stand.
 */
export const staleRecommendations = <T extends PrunableRecommendation>(recs: T[], metrics: ClusterMetrics): T[] =>
  recs.filter(rec => {
    if (isMandatoryRecommendation(rec)) return false
    const nodes = metrics[rec.connection_id]?.nodes

    if (!nodes || nodes.length < 2) return false
    const avgMem = nodes.reduce((sum, n) => sum + n.memory_usage, 0) / nodes.length
    const source = nodes.find(n => n.node === rec.source_node)

    return !!source && source.memory_usage <= avgMem + 2
  })

