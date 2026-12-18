// MOAVI 쿠버네티스 — 관리 노드 보안 기본값 (k3s CIS 강화 지침). MOAVI 가 만든 클러스터만
//  - 1.2.30: 파드에 넣어 주는 서비스 계정 토큰의 기간을 1년으로 늘려 주는 설정(k3s 기본 켜짐)을 끔
//           토큰은 정해진 기간(보통 1시간)마다 kubelet 이 새로 받아 넣으므로 요즘 클라이언트는 그대로 동작
//  - 1.2.16~1.2.19: API 감사 로그 (누가 무엇을 바꿨는지. 메타데이터만 — Secret 내용은 남기지 않음, 100MB × 10개, 30일)
//  - 1.2.27~1.2.28: etcd 에 저장하는 Secret 암호화 (k3s secrets-encryption, AES-CBC)
//  - 4.2.12~4.2.14: 모든 노드의 kubelet — 강한 TLS 암호 방식만, 파드당 프로세스 수 상한(4096), 기본 seccomp(RuntimeDefault)
//    새로 만들어지는 파드부터 적용 (이미 도는 파드는 그대로)
//  - 5.2.1: 파드 보안 기본 수준 (k3s 강화 지침대로 kube-apiserver 의 admission-control-config-file. pod-security-admission-config-file 은 RKE2 설정이라 k3s 는 조용히 무시함). 수준을 정하지 않은 네임스페이스에
//    baseline 위반을 경고(kubectl 에 보임)·감사 로그로만 남기고 막지는 않음 — 이미 도는 앱이 멈추지 않게.
//    막으려면 네임스페이스마다 enforce 라벨로 (설정 점검 '파드 보안 수준 미설정' 이 알려 줌)
//  새로 만드는 클러스터는 처음부터 이 값으로 만들고(plan.ts), 이미 만든 클러스터는 관리 작업 harden (care.ts)
//   암호화는 k3s 문서의 "이미 있는 클러스터에서 켜기" 순서: enable → 설정 넣고 관리 노드 다시 시작 → rotate-keys(기존 Secret 다시 암호화) → 다시 시작 → 상태 확인
//  RKE2: 같은 값을 넣되, 정책 파일은 RKE2 자체 설정으로 넘기고(정적 파드에 붙여 줌), Secret 암호화는 처음부터 켜져 있음 (distro.ts)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { K3S, type Dist } from "./distro"

/** MOAVI 가 고칠 수 있는 CIS 항목 (실패든 확인 필요든) */
export const HARDEN_ITEMS = ["1.1.1", "1.1.3", "1.1.5", "1.1.7", "1.2.16", "1.2.17", "1.2.18", "1.2.19", "1.2.27", "1.2.28", "1.2.30", "4.2.12", "4.2.13", "4.2.14", "5.2.1"] as const
export const canHarden = (id: string) => (HARDEN_ITEMS as readonly string[]).includes(id)

const LOGS = (d: Dist) => `${d.data}/server/logs`
const POLICY = (d: Dist) => `${d.data}/server/moavi-audit.yaml`
export const psaFile = (d: Dist) => `${d.data}/server/moavi-psa.yaml`
export const PSA_FILE = psaFile(K3S)
/** 관리 노드의 API 서버에 더하는 값
 *  RKE2 는 API 서버가 정적 파드라 파일을 따로 붙여 줘야 함: 정책 파일 두 개는 RKE2 자체 설정(audit-policy-file·pod-security-admission-config-file)으로 넘기면 RKE2 가 붙여 줌 (serverConfig) */
export const hardenArgs = (d: Dist) => [
  "service-account-extend-token-expiration=false",
  `audit-log-path=${LOGS(d)}/audit.log`, ...(d.id === "k3s" ? [`audit-policy-file=${POLICY(d)}`] : []), "audit-log-maxage=30", "audit-log-maxbackup=10", "audit-log-maxsize=100",
  ...(d.id === "k3s" ? [`admission-control-config-file=${psaFile(d)}`] : []),
]
export const HARDEN_ARGS = hardenArgs(K3S)
/** 관리 노드 설정에 더하는 줄 (config.yaml 이든 config.yaml.d 든). add: config.yaml.d 에서 앞의 값에 덧붙이기 */
export const serverConfig = (d: Dist, add = false): string[] => [
  `kube-apiserver-arg${add ? "+" : ""}:`, ...hardenArgs(d).map(a => `  - "${a}"`),
  // k3s 는 꺼져 있는 것이 기본, RKE2 는 처음부터 켜져 있음
  ...(d.id === "k3s" ? ["secrets-encryption: true"] : [`audit-policy-file: "${POLICY(d)}"`, `pod-security-admission-config-file: "${psaFile(d)}"`]),
]
/** 모든 노드의 kubelet 에 더하는 값 (CIS 4.2.12 의 권장 암호 방식 목록) */
export const KUBELET_ARGS = [
  "tls-cipher-suites=TLS_ECDHE_ECDSA_WITH_AES_128_GCM_SHA256,TLS_ECDHE_RSA_WITH_AES_128_GCM_SHA256,TLS_ECDHE_ECDSA_WITH_CHACHA20_POLY1305,TLS_ECDHE_RSA_WITH_AES_256_GCM_SHA384,TLS_ECDHE_RSA_WITH_CHACHA20_POLY1305,TLS_ECDHE_ECDSA_WITH_AES_256_GCM_SHA384",
  "pod-max-pids=4096",
  "seccomp-default=true",
]
const kubeletDropIn = (d: Dist) => `${d.etc}/config.yaml.d/moavi-kubelet.yaml`
const kubeletFile = (d: Dist) => `cat > ${kubeletDropIn(d)} <<'MOAVI_EOF'
kubelet-arg+:
${KUBELET_ARGS.map(a => `  - "${a}"`).join("\n")}
MOAVI_EOF
`
/** 감사 정책: 모든 요청을 메타데이터(누가·언제·무엇을)로. 본문은 남기지 않으므로 Secret 값이 로그에 들어가지 않음 */
export const AUDIT_POLICY = `apiVersion: audit.k8s.io/v1
kind: Policy
omitStages: ["RequestReceived"]
rules:
  - level: Metadata
`
/** 파드 보안 기본 수준: 막지 않고(privileged) baseline 위반만 경고·감사. 시스템 공간과 MOAVI 점검 공간은 뺌 */
export const PSA_CONFIG = `apiVersion: apiserver.config.k8s.io/v1
kind: AdmissionConfiguration
plugins:
  - name: PodSecurity
    configuration:
      apiVersion: pod-security.admission.config.k8s.io/v1
      kind: PodSecurityConfiguration
      defaults:
        enforce: privileged
        enforce-version: latest
        audit: baseline
        audit-version: latest
        warn: baseline
        warn-version: latest
      exemptions:
        usernames: []
        runtimeClasses: []
        namespaces: [kube-system, moavi-cis]
`
/** 서비스가 뜨기 전에 있어야 하는 파일 (없으면 API 서버가 뜨지 못함) */
export const auditFiles = (d: Dist) => `mkdir -p -m 700 ${LOGS(d)}
cat > ${POLICY(d)} <<'MOAVI_EOF'
${AUDIT_POLICY}MOAVI_EOF
cat > ${psaFile(d)} <<'MOAVI_EOF'
${PSA_CONFIG}MOAVI_EOF
`
export const AUDIT_FILES = auditFiles(K3S)

/** RKE2 관리 노드: 관리 부품(정적 파드) 명세 파일을 600 으로 (CIS 1.1.1·1.1.3·1.1.5·1.1.7)
 *  RKE2 는 CIS 모드가 아니면 644 로 쓰고, 내용이 같으면 다시 쓰지 않음 → 서비스가 뜰 때마다(올리기·설정 바꾸기로 다시 쓴 뒤) 600 으로 되돌림
 *  RKE2 의 CIS 모드(profile: cis)는 kube-system·default 등에 기본 네트워크 정책을 걸어 바깥에서 들어오는 연결을 막으므로 쓰지 않음 */
export const manifestPerms = (d: Dist) => d.id !== "rke2" ? "" : `mkdir -p /etc/systemd/system/${d.unit.server}.service.d
cat > /etc/systemd/system/${d.unit.server}.service.d/moavi-cis.conf <<'MOAVI_EOF'
[Service]
ExecStartPost=-/bin/sh -c 'chmod 600 ${d.data}/agent/pod-manifests/*.yaml'
MOAVI_EOF
systemctl daemon-reload
`
/** 관리 노드마다: 설정을 덧붙이고(다른 설정은 그대로) 다시 시작. 여러 번 해도 같음 */
export const hardenScript = (d: Dist) => `set -euo pipefail
umask 077
${auditFiles(d)}mkdir -p ${d.etc}/config.yaml.d
cat > ${d.etc}/config.yaml.d/moavi-cis.yaml <<'MOAVI_EOF'
${serverConfig(d, true).join("\n")}
MOAVI_EOF
${kubeletFile(d)}${manifestPerms(d)}systemctl restart ${d.unit.server} || true
# API 서버가 다시 뜨는지 봄. 2분 안에 뜨지 않으면 덧붙인 설정을 빼고 되돌림 (클러스터를 멈춘 채 두지 않게)
for i in $(seq 1 40); do ${d.kubectl} get --raw /readyz >/dev/null 2>&1 && exit 0; sleep 3; done
echo "API server did not come back with the MOAVI security settings; they were taken out again" >&2
rm -f ${d.etc}/config.yaml.d/moavi-cis.yaml ${kubeletDropIn(d)}
systemctl restart ${d.unit.server} || true
exit 1
`
export const HARDEN_SCRIPT = hardenScript(K3S)
/** 작업 노드마다: kubelet 설정만 덧붙이고 다시 시작. 1분 안에 다시 돌지 않으면 빼고 되돌림 */
export const workerHardenScript = (d: Dist) => `set -euo pipefail
umask 077
mkdir -p ${d.etc}/config.yaml.d
${kubeletFile(d)}systemctl restart ${d.unit.worker} || true
for i in $(seq 1 20); do systemctl is-active --quiet ${d.unit.worker} && exit 0; sleep 3; done
echo "${d.unit.worker} did not come back with the MOAVI kubelet settings; they were taken out again" >&2
rm -f ${kubeletDropIn(d)}
systemctl restart ${d.unit.worker} || true
exit 1
`
export const WORKER_HARDEN_SCRIPT = workerHardenScript(K3S)
/** 다시 시작만 (다시 암호화한 뒤 모든 관리 노드가 새 키를 읽게) */
export const restartScript = (d: Dist) => `set -euo pipefail\nsystemctl restart ${d.unit.server}\n`
export const RESTART_SCRIPT = restartScript(K3S)

/** 암호화 상태: MOAVI_ENC=Enabled|Disabled, MOAVI_STAGE=start|…|reencrypt_finished, MOAVI_HASH=match|differ */
export const encStatusScript = (d: Dist) => `set -uo pipefail
s=$(${d.bin} secrets-encrypt status 2>&1) || true
echo "MOAVI_ENC=$(printf '%s\\n' "$s" | sed -n 's/^Encryption Status: *\\([A-Za-z]*\\).*/\\1/p' | head -1)"
echo "MOAVI_STAGE=$(printf '%s\\n' "$s" | sed -n 's/^Current Rotation Stage: *\\([a-z_]*\\).*/\\1/p' | head -1)"
if printf '%s\\n' "$s" | grep -q 'All hashes match'; then echo MOAVI_HASH=match; else echo MOAVI_HASH=differ; fi
`
export const ENC_STATUS_SCRIPT = encStatusScript(K3S)
/** 첫 관리 노드에서 한 번: 암호화 준비 (설정 파일이 없을 때만) */
export const encEnableScript = (d: Dist) => `set -euo pipefail
if ${d.bin} secrets-encrypt status 2>&1 | grep -q 'no configuration file found'; then ${d.bin} secrets-encrypt enable >&2; fi
`
export const ENC_ENABLE_SCRIPT = encEnableScript(K3S)
/** 첫 관리 노드에서: 새 키로 바꾸고 이미 있는 Secret 을 모두 다시 암호화 (초당 5개쯤) */
export const encRotateScript = (d: Dist) => `set -euo pipefail\n${d.bin} secrets-encrypt rotate-keys >&2\n`
export const ENC_ROTATE_SCRIPT = encRotateScript(K3S)

export interface EncState { enabled: boolean; stage: string; match: boolean }
export const encState = (get: (key: string) => string | undefined): EncState => ({ enabled: get("ENC") === "Enabled", stage: get("STAGE") ?? "", match: get("HASH") === "match" })
/** 모두 끝남: 켜졌고, 다시 암호화가 끝났고, 모든 관리 노드의 키가 같음.
 *  RKE2 는 처음부터 켜진 채 만들어져 Secret 이 모두 암호화돼 있으므로 아직 키를 바꾸지 않은 start 도 끝난 것 */
export const encDone = (s: EncState, d: Dist = K3S) => s.enabled && s.match && (s.stage === "reencrypt_finished" || (d.id === "rke2" && s.stage === "start"))
