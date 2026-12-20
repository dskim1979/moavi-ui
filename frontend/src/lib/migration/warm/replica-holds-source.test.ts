import { describe, expect, it } from "vitest"

import { replicaHoldsSource } from "./replica-state"

describe("replicaHoldsSource", () => {
  it("is true while a XenServer replica keeps its baseline snapshot or CBT on the source pool", () => {
    expect(replicaHoldsSource({ replicaState: { engine: "xcpng", baselineSnapshotRef: "OpaqueRef:1" } })).toBe(true)
    expect(replicaHoldsSource({ replicaState: { engine: "xcpng", cbtEnabledRefs: ["OpaqueRef:2"] } })).toBe(true)
  })
  it("is false once released, for VMware replicas and for jobs without state", () => {
    expect(replicaHoldsSource({ replicaState: { engine: "xcpng", cbtEnabledRefs: [] } })).toBe(false)
    expect(replicaHoldsSource({ replicaState: { engine: "vmware", baselineSnapshotRef: "x" } })).toBe(false)
    expect(replicaHoldsSource({})).toBe(false)
    expect(replicaHoldsSource(null)).toBe(false)
  })
})
