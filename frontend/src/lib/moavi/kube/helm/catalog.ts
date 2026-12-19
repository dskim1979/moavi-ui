// MOAVI 쿠버네티스 앱 설치 — 추천 앱. 만든 곳이 직접 내는 차트를 쓰고(없으면 by 에 밝힘), 설치하면 MOAVI 의 어느 화면이 좋아지는지와 함께
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

type Two = [ko: string, en: string]
export type AppArea = "watch" | "secure" | "dev" | "data" | "net" | "work"
/** 설치할 때 물어볼 값. 설정값의 {{key}} 자리에 들어감. 종류마다 안전한 글자만 받으므로 YAML 을 깨지 않음 */
export type AskKind = "host" | "server" | "url" | "word" | "path" | "key"
export interface Ask { key: string; label: Two; kind: AskKind; hint?: string; secret?: boolean }
export interface CatalogApp {
  chart: string
  /** MOAVI 가 권하는 차트 버전: 새로 설치할 때 먼저 고르고, 이보다 낮으면 '오래됨' */
  version: string
  /** https:// 저장소, 또는 차트 하나의 oci:// 주소 */
  repo: string
  area: AppArea
  /** 만든 곳이 아니라 다른 곳에서 내는 차트면 그 이름 */
  by?: string
  ask?: Ask[]
  /** 먼저 있어야 하는 앱 (차트 이름) */
  with?: string[]
  /** 다른 앱이 쓰는 부품이라 목록에 따로 내지 않음 */
  part?: true
  /** 카드에 쓰는 색 */
  color: string
  release: string; namespace: string
  product: string; title: Two; what: Two
  /** MOAVI 에서 달라지는 것 */
  gain?: Two
  /** 먼저 알아야 할 것 */
  needs?: Two
  /** 처음 채워 둘 설정값. {{password}} 는 고를 때마다 새로 만든 비밀번호 (차트의 공개된 기본 비밀번호를 쓰지 않게) */
  values: string
}

const ISTIO = "https://blob.istio.io/istio-release/charts"
const HOST = (hint: string): Ask => ({ key: "host", kind: "host", label: ["접속할 주소", "Address to open it at"], hint })

/** Velero 차트와 노드가 받을 이미지 두 개. 인터넷 없는 설치 묶음(kube-offline-bundle.py)도 같은 것을 담음 */
export const VELERO = { chart: "12.2.6", image: "docker.io/velero/velero", tag: "v1.18.2", plugin: "docker.io/velero/velero-plugin-for-aws:v1.14.5" } as const

export const CATALOG: CatalogApp[] = [
  {
    chart: "kube-prometheus-stack", version: "96.5.0", repo: "https://prometheus-community.github.io/helm-charts", area: "watch", color: "#e6522c", release: "monitoring", namespace: "monitoring", product: "Prometheus · Grafana",
    title: ["모니터링", "Monitoring"], what: ["노드와 앱의 지표를 모으고 대시보드와 경보를 만듭니다.", "Collects metrics of nodes and apps, with dashboards and alerts."],
    gain: ["'성능' 화면에 지난 추이가 나옵니다.", "The Metrics screen shows past trends."],
    needs: ["메모리 2GB 정도를 씁니다.", "Uses about 2 GB of memory."],
    // 로그 앱(Loki)이 자기 네임스페이스에 둔 연결 정보를 Grafana 가 찾아 쓰게
    values: "prometheus:\n  prometheusSpec:\n    retention: 7d\ngrafana:\n  adminPassword: {{password}}\n  sidecar:\n    datasources:\n      searchNamespace: ALL\n",
  },
  {
    chart: "trivy-operator", version: "0.39.0", repo: "https://aquasecurity.github.io/helm-charts", area: "secure", color: "#1904da", release: "trivy-operator", namespace: "trivy-system", product: "Trivy",
    title: ["이미지 취약점 검사", "Image vulnerability scan"], what: ["돌고 있는 앱의 이미지에서 알려진 취약점을 찾습니다.", "Finds known vulnerabilities in the images that run."],
    gain: ["'보안' 화면에 취약점 목록이 나옵니다.", "The Security screen lists vulnerabilities."],
    values: "trivy:\n  ignoreUnfixed: true\n",
  },
  {
    chart: "cert-manager", version: "v1.21.3", repo: "https://charts.jetstack.io", area: "secure", color: "#1d6fe0", release: "cert-manager", namespace: "cert-manager", product: "cert-manager",
    title: ["인증서 자동 발급", "Automatic certificates"], what: ["HTTPS 인증서를 발급하고 만료 전에 갱신합니다.", "Issues HTTPS certificates and renews them in time."],
    gain: ["'보안' 화면의 인증서가 자동 갱신으로 표시됩니다.", "Certificates on the Security screen are marked as renewed automatically."],
    values: "crds:\n  enabled: true\n",
  },
  {
    chart: "opencost", version: "2.5.36", repo: "https://opencost.github.io/opencost-helm-chart", area: "watch", color: "#0f9d74", release: "opencost", namespace: "opencost", product: "OpenCost",
    title: ["사용 비용 계산", "Cost of use"], what: ["네임스페이스마다 실제로 쓴 만큼 비용을 계산합니다.", "Works out what each namespace really used."],
    gain: ["'비용' 화면에 실제 사용 비용이 나옵니다.", "The Cost screen shows the cost of real use."],
    with: ["kube-prometheus-stack"],
    values: "opencost:\n  prometheus:\n    internal:\n      enabled: true\n      serviceName: monitoring-kube-prometheus-prometheus\n      namespaceName: monitoring\n      port: 9090\n",
  },
  {
    chart: "argo-cd", version: "10.20.12", repo: "https://argoproj.github.io/argo-helm", area: "dev", color: "#ef7b4d", release: "argocd", namespace: "argocd", product: "Argo CD",
    title: ["Git 으로 배포", "Deploy from Git"], what: ["Git 에 적은 내용대로 클러스터를 맞춰 줍니다.", "Keeps the cluster in line with what is in Git."],
    gain: ["'배포'의 GitOps 에서 상태를 보고 동기화할 수 있습니다.", "Status and sync under Deployments, GitOps."],
    values: "",
  },
  {
    chart: "metrics-server", version: "3.14.0", repo: "https://kubernetes-sigs.github.io/metrics-server", area: "watch", color: "#326ce5", release: "metrics-server", namespace: "kube-system", product: "metrics-server",
    title: ["실시간 사용량", "Live usage"], what: ["노드와 파드가 지금 쓰는 CPU·메모리를 알려 줍니다.", "Tells the CPU and memory in use right now."],
    gain: ["'개요'와 '성능'에 지금 사용량이 나옵니다.", "Overview and Metrics show current usage."],
    needs: ["k3s 에는 이미 들어 있으므로 설치하지 마세요.", "k3s already has it: do not install it there."],
    values: "",
  },
  {
    chart: "harbor", version: "1.20.0", repo: "https://helm.goharbor.io", area: "dev", color: "#60b932", release: "harbor", namespace: "harbor", product: "Harbor",
    title: ["컨테이너 이미지 저장소", "Container image registry"], what: ["회사 안에 앱 이미지를 보관하고 취약점을 검사합니다.", "Keeps app images in house and scans them."],
    needs: ["관리자 이름은 admin 입니다. 저장 공간이 필요합니다.", "The admin name is admin. Needs storage."], ask: [HOST("harbor.example.com")],
    values: "externalURL: https://{{host}}\nexpose:\n  type: ingress\n  ingress:\n    hosts:\n      core: {{host}}\nharborAdminPassword: {{password}}\n",
  },
  {
    chart: "gitea", version: "12.7.0", repo: "https://dl.gitea.com/charts", area: "work", color: "#609926", release: "gitea", namespace: "gitea", product: "Gitea",
    title: ["Git 저장소", "Git server"], what: ["소스와 설정 파일을 회사 안에서 관리합니다.", "Keeps source and configuration in house."],
    needs: ["한 대로 도는 작은 구성입니다. 저장 공간이 필요합니다.", "A small setup with one replica. Needs storage."],
    values: "gitea:\n  admin:\n    username: gitea_admin\n    password: {{password}}\n  config:\n    database:\n      DB_TYPE: sqlite3\n    session:\n      PROVIDER: memory\n    cache:\n      ADAPTER: memory\n    queue:\n      TYPE: level\npostgresql-ha:\n  enabled: false\nvalkey-cluster:\n  enabled: false\n",
  },
  {
    chart: "jenkins", version: "5.15.15", repo: "https://charts.jenkins.io", area: "dev", color: "#d24939", release: "jenkins", namespace: "jenkins", product: "Jenkins",
    title: ["빌드 자동화", "Build automation"], what: ["소스가 바뀌면 자동으로 빌드하고 시험합니다.", "Builds and tests whenever the source changes."],
    needs: ["저장 공간이 필요합니다.", "Needs storage."],
    values: "controller:\n  admin:\n    password: {{password}}\n",
  },
  {
    chart: "cloudnative-pg", version: "0.30.0", repo: "https://cloudnative-pg.github.io/charts", area: "data", color: "#336791", release: "cnpg", namespace: "cnpg-system", product: "CloudNativePG",
    title: ["PostgreSQL 운영", "PostgreSQL operator"], what: ["PostgreSQL 을 여러 대로 묶고 장애 때 자동으로 넘깁니다.", "Runs replicated PostgreSQL with automatic failover."],
    values: "",
  },
  {
    chart: "mariadb-operator", version: "26.10.2", repo: "https://helm.mariadb.com/mariadb-operator", area: "data", color: "#c0765a", release: "mariadb-operator", namespace: "mariadb-system", product: "MariaDB Operator",
    title: ["MariaDB 운영", "MariaDB operator"], what: ["MariaDB 를 만들고 복제와 백업을 관리합니다.", "Creates MariaDB and looks after replication and backups."],
    with: ["mariadb-operator-crds"],
    values: "",
  },
  {
    chart: "strimzi-kafka-operator", version: "1.4.0", repo: "https://strimzi.io/charts", area: "data", color: "#1f6fb2", release: "strimzi", namespace: "strimzi", product: "Strimzi",
    title: ["Kafka 운영", "Kafka operator"], what: ["이벤트를 주고받는 Kafka 를 만들고 관리합니다.", "Creates and manages Kafka for event streams."],
    values: "",
  },
  {
    chart: "nats", version: "2.15.3", repo: "https://nats-io.github.io/k8s/helm/charts", area: "data", color: "#27aae1", release: "nats", namespace: "nats", product: "NATS",
    title: ["가벼운 메시지 전달", "Light messaging"], what: ["앱끼리 빠르게 메시지를 주고받게 합니다.", "Fast messages between apps."],
    values: "",
  },
  {
    chart: "longhorn", version: "1.13.1", repo: "https://charts.longhorn.io", area: "data", color: "#8a3b70", release: "longhorn", namespace: "longhorn-system", product: "Longhorn",
    title: ["분산 저장소", "Distributed storage"], what: ["작업 노드의 디스크를 묶어 복제본이 있는 저장 공간을 만듭니다.", "Turns the disks of the workers into replicated storage."],
    needs: ["노드마다 open-iscsi 가 있어야 하고, 작업 노드 3대를 권합니다. 저장소가 이미 있으면 필요 없습니다.", "Every node needs open-iscsi, and three workers are advised. Not needed if there is storage already."],
    values: "",
  },
  {
    chart: "kyverno", version: "3.10.0", repo: "https://kyverno.github.io/kyverno", area: "secure", color: "#ff7a1a", release: "kyverno", namespace: "kyverno", product: "Kyverno",
    title: ["배포 규칙 검사", "Deployment policies"], what: ["정한 규칙에 어긋나는 배포를 막거나 알려 줍니다.", "Blocks or reports deployments that break your rules."],
    values: "",
  },
  {
    chart: "falco", version: "9.2.2", repo: "https://falcosecurity.github.io/charts", area: "secure", color: "#00aec7", release: "falco", namespace: "falco", product: "Falco",
    title: ["이상 행동 감지", "Threat detection"], what: ["컨테이너 안의 수상한 행동을 실시간으로 알려 줍니다.", "Reports suspicious behaviour in containers as it happens."],
    needs: ["노드의 커널을 살피므로 강한 권한을 씁니다.", "It watches the kernel of the nodes, so it needs strong rights."],
    values: "",
  },
  {
    chart: "metallb", version: "0.16.2", repo: "https://metallb.github.io/metallb", area: "net", color: "#3f7ae0", release: "metallb", namespace: "metallb-system", product: "MetalLB",
    title: ["외부 접속 주소 나눠 주기", "Addresses for services"], what: ["사내망 주소를 서비스에 붙여 밖에서 접속하게 합니다.", "Gives services an address on your network."],
    needs: ["k3s 에는 비슷한 기능(servicelb)이 있어 함께 쓰면 부딪힙니다.", "k3s has a similar feature (servicelb) and the two collide."],
    values: "",
  },
  {
    chart: "keda", version: "2.21.2", repo: "https://kedacore.github.io/charts", area: "net", color: "#326ce5", release: "keda", namespace: "keda", product: "KEDA",
    title: ["일감에 맞춰 늘리고 줄이기", "Scale by workload"], what: ["밀린 일이 많으면 앱을 늘리고 없으면 0개로 줄입니다.", "Adds replicas when work piles up, down to zero when idle."],
    values: "",
  },
  {
    chart: "nextcloud", version: "9.4.6", repo: "https://nextcloud.github.io/helm", area: "work", color: "#0082c9", release: "nextcloud", namespace: "nextcloud", product: "Nextcloud",
    title: ["파일 공유·협업", "File sharing"], what: ["사내 파일 공유와 일정·문서 협업을 제공합니다.", "File sharing, calendars and documents in house."],
    needs: ["관리자 이름은 admin 입니다. 저장 공간이 필요합니다.", "The admin name is admin. Needs storage."], ask: [HOST("cloud.example.com")],
    values: "nextcloud:\n  host: {{host}}\n  username: admin\n  password: {{password}}\npersistence:\n  enabled: true\n  size: 20Gi\n",
  },
  {
    chart: "loki", version: "22.3.0", repo: "https://grafana-community.github.io/helm-charts", area: "watch", color: "#f2a73b", release: "loki", namespace: "logging", product: "Loki",
    title: ["로그 보관·검색", "Log storage and search"], what: ["모든 앱의 로그를 일주일 동안 모아 두고 Grafana 에서 찾아봅니다.", "Keeps the logs of every app for a week, to search in Grafana."],
    needs: ["10GB 저장 공간이 필요합니다. 로그를 모아 보내는 Fluent Bit 과 함께 설치하세요.", "Needs 10 GB of storage. Install it with Fluent Bit, which sends the logs."],
    values: [
      "deploymentMode: Monolithic",
      "loki:",
      "  auth_enabled: false",
      "  commonConfig:",
      "    replication_factor: 1",
      "  storage:",
      "    type: filesystem",
      "  schemaConfig:",
      "    configs:",
      "      - from: \"2024-04-01\"",
      "        store: tsdb",
      "        object_store: filesystem",
      "        schema: v13",
      "        index:",
      "          prefix: index_",
      "          period: 24h",
      "  limits_config:",
      "    retention_period: 168h",
      "  compactor:",
      "    retention_enabled: true",
      "    delete_request_store: filesystem",
      "singleBinary:",
      "  replicas: 1",
      "  persistence:",
      "    size: 10Gi",
      "read:",
      "  replicas: 0",
      "write:",
      "  replicas: 0",
      "backend:",
      "  replicas: 0",
      "gateway:",
      "  enabled: false",
      "chunksCache:",
      "  enabled: false",
      "resultsCache:",
      "  enabled: false",
      "lokiCanary:",
      "  enabled: false",
      "test:",
      "  enabled: false",
      "extraObjects:",
      "  - apiVersion: v1",
      "    kind: ConfigMap",
      "    metadata:",
      "      name: loki-grafana",
      "      labels:",
      "        grafana_datasource: \"1\"",
      "    data:",
      "      loki.yaml: |",
      "        apiVersion: 1",
      "        datasources:",
      "          - name: Loki",
      "            type: loki",
      "            access: proxy",
      "            url: http://loki.logging.svc:3100",
    ].join("\n"),
  },
  {
    chart: "fluent-bit", version: "0.59.0", repo: "https://fluent.github.io/helm-charts", area: "watch", color: "#49bda5", release: "fluent-bit", namespace: "logging", product: "Fluent Bit",
    title: ["로그 모으기", "Log collection"], what: ["노드마다 돌면서 앱의 로그를 Loki 로 보냅니다.", "Runs on every node and sends the logs of apps to Loki."],
    with: ["loki"],
    values: [
      "config:",
      "  outputs: |",
      "    [OUTPUT]",
      "        Name loki",
      "        Match *",
      "        Host loki.logging.svc",
      "        Port 3100",
      "        Labels job=fluent-bit, namespace=$kubernetes['namespace_name'], pod=$kubernetes['pod_name'], container=$kubernetes['container_name']",
      "        Retry_Limit 5",
    ].join("\n"),
  },
  {
    chart: "velero", version: VELERO.chart, repo: "https://vmware-tanzu.github.io/helm-charts", area: "secure", color: "#1a73e8", release: "velero", namespace: "velero", product: "Velero",
    title: ["클러스터 백업", "Cluster backup"], what: ["앱 설정과 자료를 S3 저장소에 백업하고 되살립니다.", "Backs up apps and their data to S3 storage, and restores them."],
    gain: ["저장소는 설치한 뒤 '백업' 화면에서 정합니다. 정하면 바로 백업을 만들고 일정을 잡을 수 있습니다.", "Choose the storage on the Backup screen after installing. Backups and schedules can be made right away."],
    needs: ["백업을 담을 S3 저장소(MinIO 등)가 있어야 합니다. 노드 디스크(k3s 기본 저장소 local-path)에 든 자료는 백업되지 않고 앱 설정만 담깁니다.", "Needs S3 storage such as MinIO for the backups. Data on the node disks (local-path, the default storage of k3s) is not backed up, only the app settings."],
    // 저장소(BackupStorageLocation)와 그 키는 설치 뒤에 '백업' 화면에서 만듦 (actions.ts backupLocation). 그래서 저장소 없이도 설치되고, 만들기 마법사가 기본으로 함께 설치함
    //  이미지는 인터넷 없는 설치 묶음(moavi/scripts/kube-offline-bundle.py 의 VELERO)과 같아야 함
    values: [
      "image:",
      `  repository: ${VELERO.image}`,
      `  tag: ${VELERO.tag}`,
      "initContainers:",
      "  - name: velero-plugin-for-aws",
      `    image: ${VELERO.plugin}`,
      "    volumeMounts:",
      "      - mountPath: /target",
      "        name: plugins",
      "configuration:",
      "  backupStorageLocation: []",
      "  volumeSnapshotLocation: []",
      "  defaultVolumesToFsBackup: true",
      "credentials:",
      "  useSecret: false",
      "snapshotsEnabled: false",
      "deployNodeAgent: true",
      "resources:",
      "  requests: { cpu: 100m, memory: 128Mi }",
      "  limits: { memory: 1Gi }",
      "nodeAgent:",
      "  resources:",
      "    requests: { cpu: 100m, memory: 128Mi }",
      "    limits: { memory: 1Gi }",
    ].join("\n"),
  },
  {
    chart: "base", version: "1.32.1", repo: ISTIO, area: "net", color: "#466bb0", release: "istio-base", namespace: "istio-system", product: "Istio", part: true,
    title: ["Istio 자원 종류", "Istio resource kinds"], what: ["Istio 가 쓰는 자원 종류를 먼저 넣습니다.", "Adds the resource kinds Istio uses."],
    values: "",
  },
  {
    chart: "istiod", version: "1.32.1", repo: ISTIO, area: "net", color: "#466bb0", release: "istiod", namespace: "istio-system", product: "Istio",
    title: ["서비스 사이 통신 관리", "Service mesh"], what: ["앱끼리의 통신을 암호화하고 흐름을 나누거나 제한합니다.", "Encrypts traffic between apps, and splits or limits it."],
    needs: ["쓸 네임스페이스에 'istio-injection=enabled' 이름표를 붙이고 앱을 다시 시작해야 적용됩니다.", "It applies to namespaces labelled 'istio-injection=enabled', once their apps restart."],
    with: ["base"],
    values: "",
  },
  {
    chart: "external-dns", version: "1.24.0", repo: "https://kubernetes-sigs.github.io/external-dns", area: "net", color: "#326ce5", release: "external-dns", namespace: "external-dns", product: "ExternalDNS",
    title: ["DNS 자동 등록", "Automatic DNS"], what: ["앱을 밖으로 열면 그 이름을 사내 DNS 서버에 자동으로 적습니다.", "Writes the names of published apps into your DNS server."],
    needs: ["동적 업데이트(RFC 2136)를 받는 DNS 서버용 설정입니다. 먼저 'external-dns' 네임스페이스에 'external-dns-tsig' 시크릿을 만들어 'secret' 항목에 TSIG 키를 넣으세요. 키 이름은 'external-dns' 로 적혀 있습니다.", "Set up for a DNS server that takes dynamic updates (RFC 2136). First create the secret 'external-dns-tsig' in the namespace 'external-dns', with the TSIG key under 'secret'. The key name is set to 'external-dns'."],
    ask: [{ key: "dns", kind: "server", label: ["DNS 서버", "DNS server"], hint: "10.0.0.53" }, { key: "zone", kind: "host", label: ["DNS 영역", "DNS zone"], hint: "apps.example.com" }],
    values: [
      "provider:",
      "  name: rfc2136",
      "policy: upsert-only",
      "domainFilters:",
      "  - {{zone}}",
      "extraArgs:",
      "  - --rfc2136-host={{dns}}",
      "  - --rfc2136-port=53",
      "  - --rfc2136-zone={{zone}}",
      "  - --rfc2136-tsig-keyname=external-dns",
      "  - --rfc2136-tsig-secret-alg=hmac-sha256",
      "  - --rfc2136-tsig-axfr",
      "env:",
      "  - name: EXTERNAL_DNS_RFC2136_TSIG_SECRET",
      "    valueFrom:",
      "      secretKeyRef:",
      "        name: external-dns-tsig",
      "        key: secret",
    ].join("\n"),
  },
  {
    chart: "external-secrets", version: "2.15.0", repo: "https://charts.external-secrets.io", area: "secure", color: "#5b4bd6", release: "external-secrets", namespace: "external-secrets", product: "External Secrets",
    title: ["비밀값 가져오기", "Secrets from a vault"], what: ["Vault 같은 비밀 보관소의 값을 클러스터로 가져와 맞춰 둡니다.", "Brings secrets from a vault into the cluster and keeps them in line."],
    needs: ["설치한 뒤 비밀 보관소 연결(SecretStore)을 만들어야 합니다.", "Create the connection to your vault (a SecretStore) afterwards."],
    values: "",
  },
  {
    chart: "keycloakx", version: "7.4.0", repo: "https://codecentric.github.io/helm-charts", by: "codecentric", area: "secure", color: "#4d9bd5", release: "keycloak", namespace: "keycloak", product: "Keycloak",
    title: ["통합 로그인", "Single sign-on"], what: ["한 번 로그인으로 여러 앱을 쓰게 하고 사내 계정(LDAP·AD)과 잇습니다.", "One login for many apps, connected to LDAP or Active Directory."],
    needs: ["관리자 이름은 admin 입니다. PostgreSQL 한 대를 함께 만들며 5GB 저장 공간이 필요합니다.", "The admin name is admin. It comes with one PostgreSQL and needs 5 GB of storage."],
    with: ["cloudnative-pg"], ask: [HOST("login.example.com")],
    values: [
      "fullnameOverride: keycloak",
      "command:",
      "  - /opt/keycloak/bin/kc.sh",
      "  - start",
      "  - --http-enabled=true",
      "  - --http-port=8080",
      "  - --hostname-strict=false",
      "secrets:",
      "  admin:",
      "    stringData:",
      "      KC_BOOTSTRAP_ADMIN_USERNAME: admin",
      "      KC_BOOTSTRAP_ADMIN_PASSWORD: {{password}}",
      "extraEnvFrom: |",
      "  - secretRef:",
      "      name: keycloak-admin",
      "extraEnv: |",
      "  - name: JAVA_OPTS_APPEND",
      "    value: -Djgroups.dns.query=keycloak-headless",
      "dbchecker:",
      "  enabled: true",
      "database:",
      "  vendor: postgres",
      "  hostname: keycloak-db-rw",
      "  port: 5432",
      "  database: app",
      "  username: app",
      "  existingSecret: keycloak-db-app",
      "  existingSecretKey: password",
      "http:",
      "  relativePath: /",
      "ingress:",
      "  enabled: true",
      "  rules:",
      "    - host: {{host}}",
      "      paths:",
      "        - path: /",
      "          pathType: Prefix",
      "extraManifests:",
      "  - apiVersion: postgresql.cnpg.io/v1",
      "    kind: Cluster",
      "    metadata:",
      "      name: keycloak-db",
      "    spec:",
      "      instances: 1",
      "      storage:",
      "        size: 5Gi",
    ].join("\n"),
  },
  {
    chart: "csi-driver-nfs", version: "4.13.6", repo: "https://raw.githubusercontent.com/kubernetes-csi/csi-driver-nfs/master/charts", area: "data", color: "#326ce5", release: "csi-driver-nfs", namespace: "csi-nfs", product: "NFS CSI",
    title: ["NFS 저장소 잇기", "NFS storage"], what: ["가지고 있는 NFS 서버를 앱의 저장 공간으로 씁니다.", "Uses your NFS server as storage for apps."],
    needs: ["저장소 종류 'nfs-csi' 가 생깁니다. 노드가 NFS 서버에 닿아야 합니다.", "Adds the storage class 'nfs-csi'. The nodes must reach the NFS server."],
    ask: [{ key: "server", kind: "server", label: ["NFS 서버", "NFS server"], hint: "10.0.0.20" }, { key: "share", kind: "path", label: ["공유 폴더", "Shared folder"], hint: "/export/kube" }],
    values: [
      "storageClass:",
      "  create: true",
      "  name: nfs-csi",
      "  parameters:",
      "    server: {{server}}",
      "    share: {{share}}",
      "  reclaimPolicy: Delete",
      "  volumeBindingMode: Immediate",
      "  mountOptions:",
      "    - nfsvers=4.1",
    ].join("\n"),
  },
  {
    chart: "valkey", version: "1.1.1", repo: "https://valkey.io/valkey-helm", area: "data", color: "#5a6ee0", release: "valkey", namespace: "valkey", product: "Valkey",
    title: ["빠른 임시 저장소", "In-memory store"], what: ["Redis 와 호환되는 캐시·세션 저장소입니다.", "A cache and session store that works like Redis."],
    needs: ["한 대로 도는 구성이고 8GB 저장 공간이 필요합니다.", "One replica, and 8 GB of storage."],
    values: [
      "auth:",
      "  enabled: true",
      "  aclUsers:",
      "    default:",
      "      permissions: \"~* &* +@all\"",
      "      password: {{password}}",
      "persistence:",
      "  enabled: true",
      "  size: 8Gi",
    ].join("\n"),
  },
  {
    chart: "rabbitmq", version: "0.21.35", repo: "oci://registry-1.docker.io/cloudpirates/rabbitmq", by: "CloudPirates", area: "data", color: "#ff6600", release: "rabbitmq", namespace: "rabbitmq", product: "RabbitMQ",
    title: ["업무 메시지 큐", "Message queue"], what: ["앱 사이의 일감을 차례로 전달합니다.", "Hands work from app to app in order."],
    needs: ["관리자 이름은 admin 입니다. 한 대로 도는 구성이고 8GB 저장 공간이 필요합니다.", "The admin name is admin. One replica, and 8 GB of storage."],
    values: [
      "auth:",
      "  username: admin",
      "  password: {{password}}",
      "persistence:",
      "  size: 8Gi",
    ].join("\n"),
  },
  {
    chart: "mariadb-operator-crds", version: "26.10.2", repo: "https://helm.mariadb.com/mariadb-operator", area: "data", color: "#c0765a", release: "mariadb-operator-crds", namespace: "mariadb-system", product: "MariaDB Operator", part: true,
    title: ["MariaDB 자원 종류", "MariaDB resource kinds"], what: ["MariaDB 운영 앱이 쓰는 자원 종류를 먼저 넣습니다.", "Adds the resource kinds of the MariaDB operator."],
    values: "",
  },
]

// ---------- 한 번에 설치하는 묶음 ----------

export interface AppSet { id: string; icon: string; color: string; title: Two; what: Two; charts: string[] }
export const SETS: AppSet[] = [
  { id: "base", icon: "ri-dashboard-3-line", color: "#1769e0", title: ["운영 기본", "Operations"], what: ["인증서, 모니터링, 로그, 백업. 운영을 시작할 때 먼저 갖출 것들입니다.", "Certificates, monitoring, logs and backup: what to have before going live."], charts: ["cert-manager", "kube-prometheus-stack", "loki", "fluent-bit", "velero"] },
  { id: "secure", icon: "ri-shield-check-line", color: "#0f9d74", title: ["보안 점검", "Security"], what: ["배포 규칙, 이미지 취약점, 이상 행동을 지켜봅니다.", "Watches deployment rules, image vulnerabilities and odd behaviour."], charts: ["kyverno", "trivy-operator", "falco"] },
  { id: "dev", icon: "ri-git-branch-line", color: "#ef7b4d", title: ["개발·배포", "Development"], what: ["이미지 저장소, 빌드, Git 배포를 갖춥니다.", "An image registry, builds, and deployment from Git."], charts: ["harbor", "jenkins", "argo-cd"] },
]

export const appOf = (chart: string) => CATALOG.find(a => a.chart === chart)

/** 고른 앱과 그 앱이 필요로 하는 앱을 설치할 차례대로 */
export function inOrder(charts: string[]): CatalogApp[] {
  const out: CatalogApp[] = []
  const add = (chart: string) => {
    const a = appOf(chart)
    if (!a || out.includes(a)) return
    a.with?.forEach(add)
    out.push(a)
  }
  // 묶음에 적힌 순서가 먼저: 인증서 앱처럼 다른 앱이 쓰는 것이 앞에 있음
  const rank = SETS.flatMap(s => s.charts)
  const at = (c: string) => rank.indexOf(c) + 1 || 999
  ;[...charts].sort((x, y) => at(x) - at(y)).forEach(add)

  return out
}

// ---------- 물어본 값 채우기 ----------

const KINDS: Record<AskKind, RegExp> = {
  host: /^(?=.{1,253}$)[a-z0-9]([-a-z0-9]*[a-z0-9])?(\.[a-z0-9]([-a-z0-9]*[a-z0-9])?)+$/, server: /^(?=.{1,253}$)[A-Za-z0-9]([-A-Za-z0-9.]*[A-Za-z0-9])?$/, url: /^https?:\/\/[A-Za-z0-9][-A-Za-z0-9.]*(:\d{1,5})?(\/[-\w./]*)?$/,
  word: /^(?=.{1,100}$)[a-z0-9]([-a-z0-9.]*[a-z0-9])?$/, path: /^\/[-\w./]{0,200}$/, key: /^[A-Za-z0-9+/=_.-]{3,200}$/,
}
const PASSWORD: Ask = { key: "password", kind: "key", label: ["관리자 비밀번호", "Admin password"] }
/** 이 앱에 물어볼 것 (새로 만든 비밀번호도 보여 주고 바꿀 수 있게) */
export const asksOf = (a: CatalogApp): Ask[] => [...(a.ask ?? []), ...(a.values.includes("{{password}}") ? [PASSWORD] : [])]
export type Answers = Record<string, string>
export const startAnswers = (a: CatalogApp): Answers => (a.values.includes("{{password}}") ? { password: newPassword() } : {})
export const answerOk = (q: Ask, v = "") => KINDS[q.kind].test(v)
/** 설정값에 아직 남아 있는 물음 가운데 답이 없거나 틀린 것 */
export const unanswered = (a: CatalogApp | undefined, text: string, v: Answers) => (a ? asksOf(a).filter(q => text.includes(`{{${q.key}}}`) && !answerOk(q, v[q.key])) : [])
export const fill = (a: CatalogApp | undefined, text: string, v: Answers) => (a ? asksOf(a).reduce((t, q) => (answerOk(q, v[q.key]) ? t.replaceAll(`{{${q.key}}}`, () => v[q.key]) : t), text) : text)


/** 헷갈리는 글자를 뺀 20자. 특수 문자를 못 받는 차트가 있어 글자와 숫자만, 종류마다 하나는 넣음 */
export function newPassword(): string {
  const sets = ["ABCDEFGHJKLMNPQRSTUVWXYZ", "abcdefghijkmnpqrstuvwxyz", "23456789"]
  const all = sets.join("")
  const one = (s: string) => { for (;;) { const n = crypto.getRandomValues(new Uint8Array(1))[0]; if (n < 256 - (256 % s.length)) return s[n % s.length] } }

  return sets.map(one).join("") + Array.from({ length: 17 }, () => one(all)).join("")
}
