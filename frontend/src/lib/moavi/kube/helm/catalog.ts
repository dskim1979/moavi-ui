// MOAVI 쿠버네티스 앱 설치 — 추천 앱. 만든 곳이 직접 내는 차트만, 설치하면 MOAVI 의 어느 화면이 좋아지는지와 함께
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

type Two = [ko: string, en: string]
export type AppArea = "watch" | "secure" | "dev" | "data" | "net" | "work"
export interface CatalogApp {
  chart: string; repo: string; area: AppArea
  /** 카드에 쓰는 색 */
  color: string
  release: string; namespace: string
  product: string; title: Two; what: Two
  /** MOAVI 에서 달라지는 것 */
  gain?: Two
  /** 먼저 알아야 할 것 */
  needs?: Two
  /** 처음 채워 둘 설정값. {{password}} 는 고를 때마다 새로 만든 비밀번호로 바뀜 (차트의 공개된 기본 비밀번호를 쓰지 않게) */
  values: string
}

export const CATALOG: CatalogApp[] = [
  {
    chart: "kube-prometheus-stack", repo: "https://prometheus-community.github.io/helm-charts", area: "watch", color: "#e6522c", release: "monitoring", namespace: "monitoring", product: "Prometheus · Grafana",
    title: ["모니터링", "Monitoring"], what: ["노드와 앱의 지표를 모으고 대시보드와 경보를 만듭니다.", "Collects metrics of nodes and apps, with dashboards and alerts."],
    gain: ["'성능' 화면에 지난 추이가 나옵니다.", "The Metrics screen shows past trends."],
    needs: ["메모리 2GB 정도를 씁니다.", "Uses about 2 GB of memory."],
    values: "prometheus:\n  prometheusSpec:\n    retention: 7d\ngrafana:\n  adminPassword: {{password}}\n",
  },
  {
    chart: "trivy-operator", repo: "https://aquasecurity.github.io/helm-charts", area: "secure", color: "#1904da", release: "trivy-operator", namespace: "trivy-system", product: "Trivy",
    title: ["이미지 취약점 검사", "Image vulnerability scan"], what: ["돌고 있는 앱의 이미지에서 알려진 취약점을 찾습니다.", "Finds known vulnerabilities in the images that run."],
    gain: ["'보안' 화면에 취약점 목록이 나옵니다.", "The Security screen lists vulnerabilities."],
    values: "trivy:\n  ignoreUnfixed: true\n",
  },
  {
    chart: "cert-manager", repo: "https://charts.jetstack.io", area: "secure", color: "#1d6fe0", release: "cert-manager", namespace: "cert-manager", product: "cert-manager",
    title: ["인증서 자동 발급", "Automatic certificates"], what: ["HTTPS 인증서를 발급하고 만료 전에 갱신합니다.", "Issues HTTPS certificates and renews them in time."],
    gain: ["'보안' 화면의 인증서가 자동 갱신으로 표시됩니다.", "Certificates on the Security screen are marked as renewed automatically."],
    values: "crds:\n  enabled: true\n",
  },
  {
    chart: "opencost", repo: "https://opencost.github.io/opencost-helm-chart", area: "watch", color: "#0f9d74", release: "opencost", namespace: "opencost", product: "OpenCost",
    title: ["사용 비용 계산", "Cost of use"], what: ["네임스페이스마다 실제로 쓴 만큼 비용을 계산합니다.", "Works out what each namespace really used."],
    gain: ["'비용' 화면에 실제 사용 비용이 나옵니다.", "The Cost screen shows the cost of real use."],
    needs: ["모니터링 앱을 먼저 설치하세요.", "Install the monitoring app first."],
    values: "opencost:\n  prometheus:\n    internal:\n      enabled: true\n      serviceName: monitoring-kube-prometheus-prometheus\n      namespaceName: monitoring\n      port: 9090\n",
  },
  {
    chart: "argo-cd", repo: "https://argoproj.github.io/argo-helm", area: "dev", color: "#ef7b4d", release: "argocd", namespace: "argocd", product: "Argo CD",
    title: ["Git 으로 배포", "Deploy from Git"], what: ["Git 에 적은 내용대로 클러스터를 맞춰 줍니다.", "Keeps the cluster in line with what is in Git."],
    gain: ["'배포'의 GitOps 에서 상태를 보고 동기화할 수 있습니다.", "Status and sync under Deployments, GitOps."],
    values: "",
  },
  {
    chart: "metrics-server", repo: "https://kubernetes-sigs.github.io/metrics-server", area: "watch", color: "#326ce5", release: "metrics-server", namespace: "kube-system", product: "metrics-server",
    title: ["실시간 사용량", "Live usage"], what: ["노드와 파드가 지금 쓰는 CPU·메모리를 알려 줍니다.", "Tells the CPU and memory in use right now."],
    gain: ["'개요'와 '성능'에 지금 사용량이 나옵니다.", "Overview and Metrics show current usage."],
    needs: ["k3s 에는 이미 들어 있으므로 설치하지 마세요.", "k3s already has it: do not install it there."],
    values: "",
  },
  {
    chart: "harbor", repo: "https://helm.goharbor.io", area: "dev", color: "#60b932", release: "harbor", namespace: "harbor", product: "Harbor",
    title: ["컨테이너 이미지 저장소", "Container image registry"], what: ["회사 안에 앱 이미지를 보관하고 취약점을 검사합니다.", "Keeps app images in house and scans them."],
    needs: ["접속할 주소로 'externalURL' 과 'expose' 를 바꾸세요. 저장 공간이 필요합니다.", "Set 'externalURL' and 'expose' to your address. Needs storage."],
    values: "externalURL: https://harbor.example.com\nexpose:\n  type: ingress\n  ingress:\n    hosts:\n      core: harbor.example.com\nharborAdminPassword: {{password}}\n",
  },
  {
    chart: "gitea", repo: "https://dl.gitea.com/charts", area: "dev", color: "#609926", release: "gitea", namespace: "gitea", product: "Gitea",
    title: ["Git 저장소", "Git server"], what: ["소스와 설정 파일을 회사 안에서 관리합니다.", "Keeps source and configuration in house."],
    needs: ["한 대로 도는 작은 구성입니다. 저장 공간이 필요합니다.", "A small setup with one replica. Needs storage."],
    values: "gitea:\n  admin:\n    username: gitea_admin\n    password: {{password}}\n  config:\n    database:\n      DB_TYPE: sqlite3\n    session:\n      PROVIDER: memory\n    cache:\n      ADAPTER: memory\n    queue:\n      TYPE: level\npostgresql-ha:\n  enabled: false\nvalkey-cluster:\n  enabled: false\n",
  },
  {
    chart: "jenkins", repo: "https://charts.jenkins.io", area: "dev", color: "#d24939", release: "jenkins", namespace: "jenkins", product: "Jenkins",
    title: ["빌드 자동화", "Build automation"], what: ["소스가 바뀌면 자동으로 빌드하고 시험합니다.", "Builds and tests whenever the source changes."],
    needs: ["저장 공간이 필요합니다.", "Needs storage."],
    values: "controller:\n  admin:\n    password: {{password}}\n",
  },
  {
    chart: "cloudnative-pg", repo: "https://cloudnative-pg.github.io/charts", area: "data", color: "#336791", release: "cnpg", namespace: "cnpg-system", product: "CloudNativePG",
    title: ["PostgreSQL 운영", "PostgreSQL operator"], what: ["PostgreSQL 을 여러 대로 묶고 장애 때 자동으로 넘깁니다.", "Runs replicated PostgreSQL with automatic failover."],
    values: "",
  },
  {
    chart: "mariadb-operator", repo: "https://helm.mariadb.com/mariadb-operator", area: "data", color: "#c0765a", release: "mariadb-operator", namespace: "mariadb-system", product: "MariaDB Operator",
    title: ["MariaDB 운영", "MariaDB operator"], what: ["MariaDB 를 만들고 복제와 백업을 관리합니다.", "Creates MariaDB and looks after replication and backups."],
    needs: ["자원 종류(mariadb-operator-crds 차트)를 먼저 설치해야 합니다.", "Install its resource kinds (the mariadb-operator-crds chart) first."],
    values: "",
  },
  {
    chart: "strimzi-kafka-operator", repo: "https://strimzi.io/charts", area: "data", color: "#1f6fb2", release: "strimzi", namespace: "strimzi", product: "Strimzi",
    title: ["Kafka 운영", "Kafka operator"], what: ["이벤트를 주고받는 Kafka 를 만들고 관리합니다.", "Creates and manages Kafka for event streams."],
    values: "",
  },
  {
    chart: "nats", repo: "https://nats-io.github.io/k8s/helm/charts", area: "data", color: "#27aae1", release: "nats", namespace: "nats", product: "NATS",
    title: ["가벼운 메시지 전달", "Light messaging"], what: ["앱끼리 빠르게 메시지를 주고받게 합니다.", "Fast messages between apps."],
    values: "",
  },
  {
    chart: "longhorn", repo: "https://charts.longhorn.io", area: "data", color: "#8a3b70", release: "longhorn", namespace: "longhorn-system", product: "Longhorn",
    title: ["분산 저장소", "Distributed storage"], what: ["작업 노드의 디스크를 묶어 복제본이 있는 저장 공간을 만듭니다.", "Turns the disks of the workers into replicated storage."],
    needs: ["노드마다 open-iscsi 가 있어야 하고, 작업 노드 3대를 권합니다. 저장소가 이미 있으면 필요 없습니다.", "Every node needs open-iscsi, and three workers are advised. Not needed if there is storage already."],
    values: "",
  },
  {
    chart: "kyverno", repo: "https://kyverno.github.io/kyverno", area: "secure", color: "#ff7a1a", release: "kyverno", namespace: "kyverno", product: "Kyverno",
    title: ["배포 규칙 검사", "Deployment policies"], what: ["정한 규칙에 어긋나는 배포를 막거나 알려 줍니다.", "Blocks or reports deployments that break your rules."],
    values: "",
  },
  {
    chart: "falco", repo: "https://falcosecurity.github.io/charts", area: "secure", color: "#00aec7", release: "falco", namespace: "falco", product: "Falco",
    title: ["이상 행동 감지", "Threat detection"], what: ["컨테이너 안의 수상한 행동을 실시간으로 알려 줍니다.", "Reports suspicious behaviour in containers as it happens."],
    needs: ["노드의 커널을 살피므로 강한 권한을 씁니다.", "It watches the kernel of the nodes, so it needs strong rights."],
    values: "",
  },
  {
    chart: "metallb", repo: "https://metallb.github.io/metallb", area: "net", color: "#3f7ae0", release: "metallb", namespace: "metallb-system", product: "MetalLB",
    title: ["외부 접속 주소 나눠 주기", "Addresses for services"], what: ["사내망 주소를 서비스에 붙여 밖에서 접속하게 합니다.", "Gives services an address on your network."],
    needs: ["k3s 에는 비슷한 기능(servicelb)이 있어 함께 쓰면 부딪힙니다.", "k3s has a similar feature (servicelb) and the two collide."],
    values: "",
  },
  {
    chart: "keda", repo: "https://kedacore.github.io/charts", area: "net", color: "#326ce5", release: "keda", namespace: "keda", product: "KEDA",
    title: ["일감에 맞춰 늘리고 줄이기", "Scale by workload"], what: ["밀린 일이 많으면 앱을 늘리고 없으면 0개로 줄입니다.", "Adds replicas when work piles up, down to zero when idle."],
    values: "",
  },
  {
    chart: "nextcloud", repo: "https://nextcloud.github.io/helm", area: "work", color: "#0082c9", release: "nextcloud", namespace: "nextcloud", product: "Nextcloud",
    title: ["파일 공유·협업", "File sharing"], what: ["사내 파일 공유와 일정·문서 협업을 제공합니다.", "File sharing, calendars and documents in house."],
    needs: ["접속할 주소로 'nextcloud.host' 를 바꾸세요. 저장 공간이 필요합니다.", "Set 'nextcloud.host' to your address. Needs storage."],
    values: "nextcloud:\n  host: cloud.example.com\n  username: admin\n  password: {{password}}\npersistence:\n  enabled: true\n  size: 20Gi\n",
  },
]

/** 헷갈리는 글자를 뺀 20자. 특수 문자를 못 받는 차트가 있어 글자와 숫자만, 종류마다 하나는 넣음 */
export function newPassword(): string {
  const sets = ["ABCDEFGHJKLMNPQRSTUVWXYZ", "abcdefghijkmnpqrstuvwxyz", "23456789"]
  const all = sets.join("")
  const one = (s: string) => { for (;;) { const n = crypto.getRandomValues(new Uint8Array(1))[0]; if (n < 256 - (256 % s.length)) return s[n % s.length] } }

  return sets.map(one).join("") + Array.from({ length: 17 }, () => one(all)).join("")
}
export const startValues = (a: CatalogApp) => a.values.replaceAll("{{password}}", newPassword)
