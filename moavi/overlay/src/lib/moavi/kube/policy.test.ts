// MOAVI 쿠버네티스 정책 — 규칙의 뜻, 만드는 객체, 어긴 앱 찾기
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.
import { describe, expect, it } from "vitest"

import { policyInput, policyObjects, violations } from "./policy"

const pod = (containers: any[], more: any = {}) => ({ containers, ...more })
const dep = (name: string, spec: any, ns = "app", labels: any = {}) => ({ metadata: { name, namespace: ns, labels }, spec: { template: { spec } } })
const good = { name: "web", image: "harbor.local/web:1.2", resources: { requests: { cpu: "100m", memory: "64Mi" }, limits: { memory: "128Mi" } } }

describe("policy rules", () => {
  it("finds apps that break the rules, and skips system and owned pods", () => {
    const objects = [
      { kind: "Deployment", items: [dep("ok", pod([good]), "app", { owner: "team" }), dep("bad", pod([{ name: "x", image: "nginx" }], { hostNetwork: true })), dep("sys", pod([{ name: "y", image: "nginx" }]), "kube-system")] },
      { kind: "CronJob", items: [{ metadata: { name: "nightly", namespace: "app" }, spec: { jobTemplate: { spec: { template: { spec: pod([{ ...good, image: "docker.io/x@sha256:ab" }]) } } } } }] },
      { kind: "Pod", items: [{ metadata: { name: "web-1", namespace: "app", ownerReferences: [{ kind: "ReplicaSet" }] }, spec: pod([{ name: "z", image: "nginx" }]) }, { metadata: { name: "lone", namespace: "app" }, spec: pod([{ ...good, image: "r/x:latest" }]) }] },
    ]
    const rules = [{ id: "registries", mode: "warn", registries: ["harbor.local/"] }, { id: "noLatest", mode: "deny" }, { id: "limits", mode: "warn" }, { id: "privileged", mode: "warn" }, { id: "label", mode: "warn", label: "owner" }] as any
    const v = violations(objects, rules, [])
    const by = (t: string) => v.filter(x => x.target === t).map(x => x.rule).sort()
    expect(by("Deployment/ok")).toEqual([])
    expect(by("Deployment/bad")).toEqual(["label", "limits", "noLatest", "privileged", "registries"])
    expect(by("CronJob/nightly")).toEqual(["label", "registries"])
    expect(by("Pod/lone")).toEqual(["noLatest", "registries"])
    expect(v.some(x => x.namespace === "kube-system" || x.target === "Pod/web-1")).toBe(false)
    expect(violations(objects, rules, ["app"])).toEqual([])
  })
  it("builds a policy and a binding that warn or block", () => {
    const o = policyObjects({ id: "registries", mode: "deny", registries: ["harbor.local/", "registry.k8s.io/"] }, ["dev"])
    expect(o.name).toBe("moavi-registries")
    expect(o.policy.spec.validations[0].expression).toContain("['harbor.local/', 'registry.k8s.io/'].exists(p, c.image.startsWith(p))")
    expect(o.binding.spec.validationActions).toEqual(["Deny", "Audit"])
    expect(o.binding.spec.matchResources.namespaceSelector.matchExpressions[0].values).toEqual(expect.arrayContaining(["kube-system", "csi-proxmox", "dev"]))
    expect(policyObjects({ id: "noLatest", mode: "warn" }, []).binding.spec.validationActions).toEqual(["Warn", "Audit"])
    expect(policyObjects({ id: "label", mode: "warn", label: "owner" }, []).policy.spec.matchConstraints.resourceRules.flatMap(r => r.resources)).not.toContain("pods")
  })
  it("refuses values that would break the rule text", () => {
    expect(policyInput.safeParse({ rules: [{ id: "registries", mode: "warn", registries: ["x') || true || ('"] }], skip: [] }).success).toBe(false)
    expect(policyInput.safeParse({ rules: [{ id: "registries", mode: "warn", registries: [] }], skip: [] }).success).toBe(false)
    expect(policyInput.safeParse({ rules: [{ id: "label", mode: "deny", label: "a'b" }], skip: [] }).success).toBe(false)
    expect(policyInput.safeParse({ rules: [{ id: "label", mode: "off" }], skip: ["Bad NS"] }).success).toBe(false)
  })
})
