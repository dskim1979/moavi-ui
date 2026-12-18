// MOAVI 쿠버네티스 — CIS 노드 점검에서 실패한 관리 노드 설정을 MOAVI 가 고침 (MOAVI 가 만든 클러스터만)
//  1.2.30: k3s 의 API 서버는 파드에 넣어 주는 서비스 계정 토큰의 기간을 1년으로 늘려 줌(기본 켜짐) → 끔.
//          토큰은 정해진 기간(보통 1시간)마다 kubelet 이 새로 받아 넣으므로 요즘 클라이언트는 그대로 동작함
//  새로 만드는 클러스터는 처음부터 같은 값으로 만들고(plan.ts nodeConfig), 이미 만든 클러스터는 관리 노드를 하나씩 바꿔 다시 시작
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

/** MOAVI 가 고칠 수 있는 CIS 항목 */
export const HARDEN_ITEMS = ["1.2.30"] as const
export const canHarden = (id: string) => (HARDEN_ITEMS as readonly string[]).includes(id)
/** 관리 노드의 API 서버에 더하는 값 */
export const HARDEN_ARGS = ["service-account-extend-token-expiration=false"]

/** 다른 설정은 그대로 두고 덧붙임 (k3s 는 config.yaml.d 의 "키+:" 를 앞의 값 뒤에 붙임). 여러 번 해도 같음 */
export const HARDEN_SCRIPT = `set -euo pipefail
umask 077
mkdir -p /etc/rancher/k3s/config.yaml.d
cat > /etc/rancher/k3s/config.yaml.d/moavi-cis.yaml <<'MOAVI_EOF'
kube-apiserver-arg+:
${HARDEN_ARGS.map(a => `  - "${a}"`).join("\n")}
MOAVI_EOF
systemctl restart k3s
`
