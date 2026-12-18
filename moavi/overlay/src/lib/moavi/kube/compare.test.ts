// MOAVI 쿠버네티스 — 두 클러스터 비교: 다른 것만
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.
import { describe, expect, it, vi } from "vitest"

vi.mock("./client", () => ({ kube: vi.fn(), kubeList: vi.fn() }))
vi.mock("./views", () => ({ VIEWS: {} }))

import { diff, type Snapshot } from "./compare"

const base: Snapshot = { version: "v1.37.4+k3s1", nodes: { server: "1 · v1.37.4+k3s1", worker: "3 · v1.37.4+k3s1" }, apps: { "monitoring/kps": "kube-prometheus-stack 80.1.0" }, namespaces: ["default", "monitoring"], classes: { "local-path": "rancher.io/local-path (default)" }, crds: ["a.example.com"], policies: [], ingress: ["traefik (traefik.io/ingress-controller)"] }

describe("compare", () => {
  it("shows only what differs, with blanks where one side has nothing", () => {
    const other: Snapshot = { ...base, version: "v1.36.2+k3s1", apps: { "monitoring/kps": "kube-prometheus-stack 79.0.0", "logging/loki": "loki 6.0.0" }, namespaces: ["default", "monitoring", "logging"], policies: ["moavi-no-latest: Warn+Audit"] }
    expect(diff(base, other)).toEqual([
      { area: "version", item: "Kubernetes", a: "v1.37.4+k3s1", b: "v1.36.2+k3s1" },
      { area: "apps", item: "logging/loki", a: "", b: "loki 6.0.0" },
      { area: "apps", item: "monitoring/kps", a: "kube-prometheus-stack 80.1.0", b: "kube-prometheus-stack 79.0.0" },
      { area: "namespaces", item: "logging", a: "", b: "✓" },
      { area: "policies", item: "moavi-no-latest: Warn+Audit", a: "", b: "✓" },
    ])
    expect(diff(base, base)).toEqual([])
  })
})
