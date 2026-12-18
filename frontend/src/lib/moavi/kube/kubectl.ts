// MOAVI 쿠버네티스 — 브라우저 kubectl: 사용자마다 moavi-access 에 kubectl 파드 하나, 터미널로 연결
//  권한은 MOAVI 역할을 따름: 관리(k8s.manage) → admin, 아니면 view. 둘 다 노드·저장소 종류 같은 클러스터 범위는 읽기만
//  파드는 4시간이면 스스로 끝남. 파드 접속(podAccess)을 끈 클러스터에서는 쓰지 않음 (kubectl exec 로 우회되지 않게)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { createHash } from "node:crypto"

import { kube, KubeError, type Kube } from "./client"

export const NS = "moavi-access"
const MANAGED = { "app.kubernetes.io/managed-by": "moavi" }
const IMAGES: Record<string, string> = { "34": "1.34.13", "35": "1.35.12", "36": "1.36.8", "37": "1.37.4" }
export type Level = "view" | "admin"

/** 클러스터와 같은 부 버전의 kubectl (없으면 가장 가까운 것) */
export function imageFor(gitVersion: string) {
  const minor = /^v?1\.(\d+)/.exec(gitVersion)?.[1] ?? "37"
  const keys = Object.keys(IMAGES).map(Number)
  const near = keys.reduce((a, b) => (Math.abs(b - Number(minor)) < Math.abs(a - Number(minor)) ? b : a))

  return `docker.io/alpine/k8s:${IMAGES[String(near)]}`
}

export const podName = (user: string) => `moavi-kubectl-${createHash("sha256").update(user.toLowerCase()).digest("hex").slice(0, 10)}`

export function podSpec(name: string, level: Level, image: string, user: string) {
  return {
    apiVersion: "v1", kind: "Pod",
    metadata: { name, namespace: NS, labels: { "moavi.io/kubectl": level }, annotations: { "moavi.io/user": user } },
    spec: {
      serviceAccountName: `moavi-kubectl-${level}`, restartPolicy: "Never", activeDeadlineSeconds: 4 * 3600, terminationGracePeriodSeconds: 1,
      securityContext: { runAsNonRoot: true, runAsUser: 1000, runAsGroup: 1000, seccompProfile: { type: "RuntimeDefault" } },
      containers: [{
        name: "kubectl", image, command: ["sleep", String(4 * 3600)], workingDir: "/tmp", env: [{ name: "HOME", value: "/tmp" }, { name: "PS1", value: "kubectl:\\w$ " }],
        resources: { requests: { cpu: "10m", memory: "64Mi" }, limits: { cpu: "500m", memory: "256Mi" } },
        securityContext: { allowPrivilegeEscalation: false, capabilities: { drop: ["ALL"] } },
      }],
    },
  }
}

const ensure = (k: Kube, p: string, body: unknown) => kube(k, p, { method: "POST", body }).catch(e => { if (!(e instanceof KubeError && e.status === 409)) throw e })

async function ensureAccounts(k: Kube, level: Level) {
  await ensure(k, "/api/v1/namespaces", { apiVersion: "v1", kind: "Namespace", metadata: { name: NS, labels: { ...MANAGED, "pod-security.kubernetes.io/enforce": "restricted" } } })
  // 개인 접속 목록(managed-by=moavi)에 섞이지 않게 다른 이름표
  await ensure(k, `/api/v1/namespaces/${NS}/serviceaccounts`, { apiVersion: "v1", kind: "ServiceAccount", metadata: { name: `moavi-kubectl-${level}`, labels: { "moavi.io/kubectl-account": "true" } } })
  const rbac = "/apis/rbac.authorization.k8s.io/v1"
  await kube(k, `${rbac}/clusterroles/moavi-kubectl-cluster-read?fieldManager=moavi&force=true`, { method: "PATCH", contentType: "application/apply-patch+yaml", body: {
    apiVersion: "rbac.authorization.k8s.io/v1", kind: "ClusterRole", metadata: { name: "moavi-kubectl-cluster-read", labels: MANAGED },
    rules: [{ apiGroups: [""], resources: ["nodes", "namespaces", "persistentvolumes"], verbs: ["get", "list", "watch"] }, { apiGroups: ["storage.k8s.io"], resources: ["storageclasses"], verbs: ["get", "list", "watch"] }, { apiGroups: ["apiextensions.k8s.io"], resources: ["customresourcedefinitions"], verbs: ["get", "list", "watch"] }, { apiGroups: ["metrics.k8s.io"], resources: ["nodes", "pods"], verbs: ["get", "list"] }],
  } })
  for (const role of [level, "moavi-kubectl-cluster-read"]) {
    const name = `moavi-kubectl-${level}-${role === level ? "ns" : "cluster"}`
    await kube(k, `${rbac}/clusterrolebindings/${name}?fieldManager=moavi&force=true`, { method: "PATCH", contentType: "application/apply-patch+yaml", body: {
      apiVersion: "rbac.authorization.k8s.io/v1", kind: "ClusterRoleBinding", metadata: { name, labels: MANAGED },
      roleRef: { apiGroup: "rbac.authorization.k8s.io", kind: "ClusterRole", name: role }, subjects: [{ kind: "ServiceAccount", name: `moavi-kubectl-${level}`, namespace: NS }],
    } })
  }
}

/** 파드가 떠 있게 하고 이름을 돌려줌. 권한이 바뀌었거나 끝난 파드는 새로 만듦 */
export async function openKubectl(k: Kube, user: string, level: Level, wait = { tries: 45, ms: 2000 }) {
  const name = podName(user)
  const path = `/api/v1/namespaces/${NS}/pods/${name}`
  let pod = await kube<any>(k, path).catch(e => { if (e instanceof KubeError && e.status === 404) return null; throw e })
  if (pod && (pod.metadata.labels?.["moavi.io/kubectl"] !== level || !["Pending", "Running"].includes(pod.status?.phase) || pod.metadata.deletionTimestamp)) {
    await kube(k, `${path}?gracePeriodSeconds=0`, { method: "DELETE" }).catch(() => undefined)
    for (let i = 0; i < 30 && await kube(k, path).then(() => true, () => false); i++) await new Promise(r => setTimeout(r, 1000))
    pod = null
  }
  if (!pod) {
    await ensureAccounts(k, level)
    const v = await kube<any>(k, "/version").catch(() => ({}))
    await kube(k, `/api/v1/namespaces/${NS}/pods`, { method: "POST", body: podSpec(name, level, imageFor(String(v?.gitVersion ?? "")), user) })
  }
  for (let i = 0; i < wait.tries; i++) {
    pod = await kube<any>(k, path)
    if (pod.status?.phase === "Running" && pod.status?.containerStatuses?.[0]?.ready) return { ns: NS, pod: name, container: "kubectl" }
    const why = pod.status?.containerStatuses?.[0]?.state?.waiting?.reason
    if (["ErrImagePull", "ImagePullBackOff", "InvalidImageName"].includes(why)) throw new KubeError("The kubectl image could not be pulled", 424, "kubectl.image")
    if (["Failed", "Succeeded"].includes(pod.status?.phase)) throw new KubeError("The kubectl pod stopped", 424, "kubectl.stopped")
    await new Promise(r => setTimeout(r, wait.ms))
  }
  throw new KubeError("The kubectl pod did not start in time", 504, "kubectl.timeout")
}

export async function closeKubectl(k: Kube, user: string) {
  await kube(k, `/api/v1/namespaces/${NS}/pods/${podName(user)}?gracePeriodSeconds=0`, { method: "DELETE" }).catch(e => { if (!(e instanceof KubeError && e.status === 404)) throw e })

  return { ok: true }
}
