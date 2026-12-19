// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.
import { describe, expect, it } from "vitest"

import { rbacCis, safeToTurnOff } from "./rbac-cis"

const role = (name: string, rules: object[], ns?: string) => ({ metadata: { name, ...(ns ? { namespace: ns } : {}) }, rules })
const bind = (name: string, roleRef: object, subjects: object[], ns?: string) => ({ metadata: { name, ...(ns ? { namespace: ns } : {}) }, roleRef, subjects })
const cr = (name: string) => ({ kind: "ClusterRole", name })
const sa = (namespace: string, name: string, more: object = {}) => ({ metadata: { namespace, name }, ...more })
const pod = (namespace: string, name: string, spec: object = {}, owner?: string) => ({ metadata: { namespace, name, ...(owner ? { ownerReferences: [{ kind: "ReplicaSet", name: owner }] } : {}) }, spec, status: { phase: "Running" } })

const base = {
  clusterRoles: [
    role("cluster-admin", [{ apiGroups: ["*"], resources: ["*"], verbs: ["*"] }]),
    role("system:node", [{ apiGroups: [""], resources: ["secrets"], verbs: ["get"] }]),
    role("reader", [{ apiGroups: [""], resources: ["secrets", "configmaps"], verbs: ["get", "list"] }]),
    role("ops", [{ apiGroups: ["apps"], resources: ["*"], verbs: ["get"] }, { apiGroups: [""], resources: ["pods"], verbs: ["create", "delete"] }]),
    role("granter", [{ apiGroups: ["rbac.authorization.k8s.io"], resources: ["clusterroles"], verbs: ["bind", "escalate"] }]),
  ],
  roles: [role("deployer", [{ apiGroups: [""], resources: ["pods"], verbs: ["*"] }], "shop")],
  clusterBindings: [
    bind("alice-admin", cr("cluster-admin"), [{ kind: "User", name: "alice" }, { kind: "Group", name: "system:masters" }]),
    bind("moavi", cr("cluster-admin"), [{ kind: "ServiceAccount", namespace: "kube-system", name: "moavi" }]),
    bind("helm-kube-system-traefik", cr("cluster-admin"), [{ kind: "ServiceAccount", namespace: "kube-system", name: "helm-traefik" }]),
    bind("system:node", cr("system:node"), [{ kind: "Group", name: "system:nodes" }]),
    bind("audit", cr("reader"), [{ kind: "Group", name: "auditors" }]),
    bind("ops", cr("ops"), [{ kind: "ServiceAccount", namespace: "ci", name: "runner" }]),
    bind("granter", cr("granter"), [{ kind: "User", name: "bob" }]),
  ],
  bindings: [bind("deploy", { kind: "Role", name: "deployer" }, [{ kind: "ServiceAccount", namespace: "shop", name: "default" }], "shop")],
  accounts: [sa("kube-system", "default"), sa("shop", "default"), sa("web", "default"), sa("quiet", "default", { automountServiceAccountToken: false }), sa("web", "api"), sa("ci", "runner")],
  pods: [
    pod("web", "w-1", {}, "web-abc"), pod("web", "w-2", {}, "web-abc"), pod("web", "api-1", { serviceAccountName: "api" }),
    pod("web", "off-1", { automountServiceAccountToken: false }), pod("ci", "run-1", { serviceAccountName: "runner" }), pod("kube-system", "dns", {}),
  ],
}
const v = rbacCis(base)
const of = (id: string) => v.items.filter(i => i.id === id).map(i => `${i.kind} ${i.who} @ ${i.via}`)

describe("CIS 5.1", () => {
  it("names who holds cluster-admin, keeps the MOAVI account apart and leaves out the built-in ones", () => {
    expect(of("5.1.1")).toEqual(["User alice @ ClusterRoleBinding/alice-admin", "Group system:masters @ ClusterRoleBinding/alice-admin", "ServiceAccount kube-system/moavi @ ClusterRoleBinding/moavi"])
    expect(v.items.find(i => i.who === "kube-system/moavi")?.moavi).toBe(true)
    expect(of("5.1.7")).toEqual(["Group system:masters @ ClusterRoleBinding/alice-admin"])
  })
  it("finds reading Secrets, wildcards, making pods and rights that escalate, with the binding that gave them", () => {
    expect(of("5.1.2")).toEqual(["Group auditors @ ClusterRoleBinding/audit"])
    expect(of("5.1.3")).toEqual(["ServiceAccount ci/runner @ ClusterRoleBinding/ops", "ServiceAccount shop/default @ RoleBinding/shop/deploy"])
    expect(of("5.1.4")).toEqual(["ServiceAccount ci/runner @ ClusterRoleBinding/ops", "ServiceAccount shop/default @ RoleBinding/shop/deploy"])
    expect(of("5.1.8")).toEqual(["User bob @ ClusterRoleBinding/granter"])
    expect(v.items.find(i => i.id === "5.1.3" && i.who === "shop/default")).toMatchObject({ scope: "shop", role: "Role/deployer" })
  })
  it("looks at the default account of each namespace, and says where the token can go without harm", () => {
    expect(v.defaults).toEqual([
      { namespace: "quiet", automount: false, bound: false, pods: 0 },
      { namespace: "shop", automount: true, bound: true, pods: 0 },
      { namespace: "web", automount: true, bound: false, pods: 3 },
    ])
    expect(of("5.1.5")).toEqual(["ServiceAccount shop/default @ ", "ServiceAccount web/default @ "])
    // shop 의 기본 계정은 권한이 있어 끄면 앱이 API 를 잃을 수 있음 → 끄자고 하지 않음
    expect(safeToTurnOff(v)).toEqual(["web"])
  })
  it("finds pods that carry a token for an account with no rights, once per workload", () => {
    expect(of("5.1.6")).toEqual(["ServiceAccount web/default @ web/ReplicaSet/web-abc", "ServiceAccount web/api @ web/Pod/api-1"])
  })
  it("leaves out what Kubernetes, k3s, RKE2 and the MOAVI CIS check made themselves", () => {
    const w = rbacCis({
      ...base,
      clusterBindings: [
        bind("cluster-admin", cr("cluster-admin"), [{ kind: "Group", name: "system:masters" }]),
        bind("rke2-cloud-controller-manager", cr("ops"), [{ kind: "User", name: "rke2-cloud-controller-manager" }]),
        { ...bind("defaults", cr("cluster-admin"), [{ kind: "User", name: "carol" }]), metadata: { name: "defaults", labels: { "kubernetes.io/bootstrapping": "rbac-defaults" } } },
        bind("rke2-for-dave", cr("ops"), [{ kind: "User", name: "dave" }]),
      ],
      bindings: [],
      accounts: [sa("moavi-cis", "default")],
      pods: [pod("moavi-cis", "kube-bench-1")],
    })
    expect(w.items.map(i => `${i.id} ${i.who}`)).toEqual(["5.1.3 dave", "5.1.4 dave"])
    expect(w.defaults).toEqual([])
  })
  it("has nothing to say about an empty cluster", () => {
    expect(rbacCis({ clusterRoles: [], roles: [], clusterBindings: [], bindings: [], accounts: [], pods: [] })).toEqual({ items: [], defaults: [] })
  })
})
