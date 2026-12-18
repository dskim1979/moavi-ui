// MOAVI 쿠버네티스 — 두 클러스터 비교: 버전, 노드, 설치한 앱(Helm), 네임스페이스, 저장소 종류, 사용자 정의 자원, 정책, Ingress 종류
//  같은 앱을 여러 곳에 두는 경우(개발·운영, 본사·지사) 어디가 다른지 한 번에 봄. 이름과 버전만 읽음
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { kube, kubeList, type Kube } from "./client"
import { VIEWS } from "./views"

export interface Snapshot { version: string; nodes: Record<string, string>; apps: Record<string, string>; namespaces: string[]; classes: Record<string, string>; crds: string[]; policies: string[]; ingress: string[] }
export interface DiffRow { area: string; item: string; a: string; b: string }

const soft = (k: Kube, p: string) => kubeList(k, p).then(r => r.items, () => [] as any[])

export async function snapshot(k: Kube): Promise<Snapshot> {
  const [version, nodes, helm, ns, classes, crds, vap, ing] = await Promise.all([
    kube<any>(k, "/version").catch(() => null), soft(k, "/api/v1/nodes"), VIEWS.helm(k, new URLSearchParams()).catch(() => ({ releases: [] })) as Promise<any>,
    soft(k, "/api/v1/namespaces"), soft(k, "/apis/storage.k8s.io/v1/storageclasses"), soft(k, "/apis/apiextensions.k8s.io/v1/customresourcedefinitions"),
    soft(k, "/apis/admissionregistration.k8s.io/v1/validatingadmissionpolicybindings"), soft(k, "/apis/networking.k8s.io/v1/ingressclasses"),
  ])
  const roleOf = (n: any) => (Object.keys(n.metadata?.labels ?? {}).some(l => /node-role\.kubernetes\.io\/(control-plane|master)/.test(l)) ? "server" : "worker")

  return {
    version: String(version?.gitVersion ?? ""),
    nodes: Object.fromEntries(["server", "worker"].map(r => { const of = nodes.filter(n => roleOf(n) === r); return [r, of.length ? `${of.length} · ${[...new Set(of.map(n => n.status?.nodeInfo?.kubeletVersion))].join(", ")}` : "0"] })),
    apps: Object.fromEntries((helm.releases ?? []).map((r: any) => [`${r.namespace}/${r.name}`, `${r.chart || "?"} ${r.chartVersion || ""}`.trim()])),
    namespaces: ns.map(n => n.metadata.name).sort(),
    classes: Object.fromEntries(classes.map(c => [c.metadata.name, `${c.provisioner}${c.metadata.annotations?.["storageclass.kubernetes.io/is-default-class"] === "true" ? " (default)" : ""}`])),
    crds: crds.map(c => c.metadata.name).sort(),
    policies: vap.map(b => `${b.spec?.policyName ?? b.metadata.name}: ${(b.spec?.validationActions ?? []).join("+")}`).sort(),
    ingress: ing.map(c => `${c.metadata.name} (${c.spec?.controller ?? ""})`).sort(),
  }
}

/** 다른 것만. 한쪽에만 있으면 다른 쪽은 빈 값 */
export function diff(a: Snapshot, b: Snapshot): DiffRow[] {
  const rows: DiffRow[] = []
  const map = (area: string, x: Record<string, string>, y: Record<string, string>) => { for (const key of [...new Set([...Object.keys(x), ...Object.keys(y)])].sort()) if (x[key] !== y[key]) rows.push({ area, item: key, a: x[key] ?? "", b: y[key] ?? "" }) }
  const set = (area: string, x: string[], y: string[]) => map(area, Object.fromEntries(x.map(v => [v, "✓"])), Object.fromEntries(y.map(v => [v, "✓"])))
  if (a.version !== b.version) rows.push({ area: "version", item: "Kubernetes", a: a.version, b: b.version })
  map("nodes", a.nodes, b.nodes)
  map("apps", a.apps, b.apps)
  set("namespaces", a.namespaces, b.namespaces)
  map("classes", a.classes, b.classes)
  set("policies", a.policies, b.policies)
  set("ingress", a.ingress, b.ingress)
  set("crds", a.crds, b.crds)

  return rows
}
