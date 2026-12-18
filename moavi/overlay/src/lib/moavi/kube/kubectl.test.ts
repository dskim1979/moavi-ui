// MOAVI 쿠버네티스 — 브라우저 kubectl: 이미지 버전, 사용자별 파드, 권한이 바뀌면 새로 만듦
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.
import { describe, expect, it, vi } from "vitest"

const h = vi.hoisted(() => ({ calls: [] as string[], pod: null as any }))
vi.mock("./client", () => {
  class KubeError extends Error { constructor(m: string, public status: number, public reason?: string) { super(m) } }
  return {
    KubeError,
    kube: async (_k: any, path: string, o: any = {}) => {
      h.calls.push(`${o.method ?? "GET"} ${path.split("?")[0]}`)
      if (path === "/version") return { gitVersion: "v1.36.2+k3s1" }
      if (path.includes("/pods/moavi-kubectl-")) {
        if (o.method === "DELETE") { h.pod = null; return {} }
        if (!h.pod) throw new KubeError("nf", 404)
        return h.pod
      }
      if (o.method === "POST" && path.endsWith("/pods")) { h.pod = { ...o.body, status: { phase: "Running", containerStatuses: [{ ready: true }] } }; return h.pod }
      return {}
    },
  }
})

import { imageFor, openKubectl, podName, podSpec } from "./kubectl"

const k = { id: "c", target: {} } as any

describe("browser kubectl", () => {
  it("picks the kubectl of the same minor version, or the nearest", () => {
    expect(imageFor("v1.36.2+k3s1")).toBe("docker.io/alpine/k8s:1.36.8")
    expect(imageFor("v1.40.0")).toBe("docker.io/alpine/k8s:1.37.4")
    expect(imageFor("")).toBe("docker.io/alpine/k8s:1.37.4")
  })
  it("gives each user one pod that passes the restricted pod security", () => {
    expect(podName("Kim@corp")).toBe(podName("kim@corp"))
    expect(podName("kim@corp")).not.toBe(podName("lee@corp"))
    const s = podSpec("p", "view", "img", "kim").spec
    expect(s.securityContext.runAsNonRoot).toBe(true)
    expect(s.containers[0].securityContext).toEqual({ allowPrivilegeEscalation: false, capabilities: { drop: ["ALL"] } })
    expect(s.serviceAccountName).toBe("moavi-kubectl-view")
  })
  it("makes the pod once, reuses it, and remakes it when the rights change", async () => {
    h.pod = null; h.calls = []
    expect(await openKubectl(k, "kim", "view", { tries: 2, ms: 1 })).toEqual({ ns: "moavi-access", pod: podName("kim"), container: "kubectl" })
    expect(h.pod.spec.containers[0].image).toBe("docker.io/alpine/k8s:1.36.8")
    expect(h.calls.filter(c => c.includes("clusterrolebindings"))).toHaveLength(2)
    h.calls = []
    await openKubectl(k, "kim", "view", { tries: 2, ms: 1 })
    expect(h.calls.some(c => c.startsWith("POST"))).toBe(false)
    await openKubectl(k, "kim", "admin", { tries: 2, ms: 1 })
    expect(h.calls.some(c => c.startsWith("DELETE"))).toBe(true)
    expect(h.pod.metadata.labels["moavi.io/kubectl"]).toBe("admin")
  })
  it("says when the image cannot be pulled", async () => {
    h.pod = { metadata: { labels: { "moavi.io/kubectl": "view" } }, status: { phase: "Pending", containerStatuses: [{ state: { waiting: { reason: "ImagePullBackOff" } } }] } }
    await expect(openKubectl(k, "kim", "view", { tries: 2, ms: 1 })).rejects.toMatchObject({ reason: "kubectl.image" })
  })
})
