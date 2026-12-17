// MOAVI 쿠버네티스 앱 설치 — 추천 앱. 만든 곳이 직접 내는 차트만, 설치하면 MOAVI 의 어느 화면이 좋아지는지와 함께
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

type Two = [ko: string, en: string]
export interface CatalogApp {
  chart: string; repo: string; icon: string
  title: Two; what: Two
  /** MOAVI 에서 달라지는 것 */
  gain?: Two
  /** 먼저 알아야 할 것 */
  needs?: Two
  release: string; namespace: string
  /** 처음 채워 둘 설정값 */
  values: string
}

export const CATALOG: CatalogApp[] = [
  {
    chart: "kube-prometheus-stack", repo: "https://prometheus-community.github.io/helm-charts", icon: "ri-line-chart-line", release: "monitoring", namespace: "monitoring",
    title: ["모니터링 (Prometheus·Grafana)", "Monitoring (Prometheus, Grafana)"], what: ["노드와 앱의 지표를 모으고 대시보드와 경보를 만듭니다.", "Collects metrics of nodes and apps, with dashboards and alerts."],
    gain: ["'성능' 화면에 지난 추이가 나옵니다.", "The Metrics screen shows past trends."], needs: ["메모리 2GB 정도를 씁니다.", "Uses about 2 GB of memory."],
    values: "prometheus:\n  prometheusSpec:\n    retention: 7d\n",
  },
  {
    chart: "trivy-operator", repo: "https://aquasecurity.github.io/helm-charts", icon: "ri-shield-check-line", release: "trivy-operator", namespace: "trivy-system",
    title: ["이미지 취약점 검사 (Trivy)", "Image vulnerability scan (Trivy)"], what: ["돌고 있는 앱의 이미지에서 알려진 취약점을 찾습니다.", "Finds known vulnerabilities in the images that run."],
    gain: ["'보안' 화면에 취약점 목록이 나옵니다.", "The Security screen lists vulnerabilities."], values: "trivy:\n  ignoreUnfixed: true\n",
  },
  {
    chart: "cert-manager", repo: "https://charts.jetstack.io", icon: "ri-lock-2-line", release: "cert-manager", namespace: "cert-manager",
    title: ["인증서 자동 발급 (cert-manager)", "Automatic certificates (cert-manager)"], what: ["HTTPS 인증서를 발급하고 만료 전에 갱신합니다.", "Issues HTTPS certificates and renews them in time."],
    gain: ["'보안' 화면의 인증서가 자동 갱신으로 표시됩니다.", "Certificates on the Security screen are marked as renewed automatically."], values: "crds:\n  enabled: true\n",
  },
  {
    chart: "opencost", repo: "https://opencost.github.io/opencost-helm-chart", icon: "ri-money-dollar-circle-line", release: "opencost", namespace: "opencost",
    title: ["사용 비용 계산 (OpenCost)", "Cost of use (OpenCost)"], what: ["네임스페이스마다 실제로 쓴 만큼 비용을 계산합니다.", "Works out what each namespace really used."],
    gain: ["'비용' 화면에 실제 사용 비용이 나옵니다.", "The Cost screen shows the cost of real use."], needs: ["모니터링 앱을 먼저 설치하세요.", "Install the monitoring app first."],
    values: "opencost:\n  prometheus:\n    internal:\n      enabled: true\n      serviceName: monitoring-kube-prometheus-prometheus\n      namespaceName: monitoring\n      port: 9090\n",
  },
  {
    chart: "argo-cd", repo: "https://argoproj.github.io/argo-helm", icon: "ri-git-branch-line", release: "argocd", namespace: "argocd",
    title: ["Git 으로 배포 (Argo CD)", "Deploy from Git (Argo CD)"], what: ["Git 에 적은 내용대로 클러스터를 맞춰 줍니다.", "Keeps the cluster in line with what is in Git."],
    gain: ["'배포'의 GitOps 에서 상태를 보고 동기화할 수 있습니다.", "Status and sync under Deployments, GitOps."], values: "",
  },
  {
    chart: "metrics-server", repo: "https://kubernetes-sigs.github.io/metrics-server", icon: "ri-pulse-line", release: "metrics-server", namespace: "kube-system",
    title: ["실시간 사용량 (metrics-server)", "Live usage (metrics-server)"], what: ["노드와 파드가 지금 쓰는 CPU·메모리를 알려 줍니다.", "Tells the CPU and memory in use right now."],
    gain: ["'개요'와 '성능'에 지금 사용량이 나옵니다.", "Overview and Metrics show current usage."], needs: ["k3s 에는 이미 들어 있으므로 설치하지 마세요.", "k3s already has it: do not install it there."], values: "",
  },
  {
    chart: "cloudnative-pg", repo: "https://cloudnative-pg.github.io/charts", icon: "ri-database-2-line", release: "cnpg", namespace: "cnpg-system",
    title: ["PostgreSQL 운영 (CloudNativePG)", "PostgreSQL operator (CloudNativePG)"], what: ["PostgreSQL 을 여러 대로 묶고 장애 때 자동으로 넘깁니다.", "Runs replicated PostgreSQL with automatic failover."], values: "",
  },
  {
    chart: "longhorn", repo: "https://charts.longhorn.io", icon: "ri-hard-drive-3-line", release: "longhorn", namespace: "longhorn-system",
    title: ["분산 저장소 (Longhorn)", "Distributed storage (Longhorn)"], what: ["작업 노드의 디스크를 묶어 복제본이 있는 저장 공간을 만듭니다.", "Turns the disks of the workers into replicated storage."],
    needs: ["노드마다 open-iscsi 가 있어야 하고, 작업 노드 3대를 권합니다. 저장소가 이미 있으면 필요 없습니다.", "Every node needs open-iscsi, and three workers are advised. Not needed if there is storage already."], values: "",
  },
]
