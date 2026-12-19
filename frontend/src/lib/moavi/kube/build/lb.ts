// MOAVI 쿠버네티스 외부 주소 (로드밸런서) — MOAVI 가 만든 클러스터에 MetalLB 와 주소 풀
//  k3s 에 들어 있는 servicelb 는 노드 주소를 그대로 내주어 서비스마다 주소를 따로 줄 수 없음: 끄고 MetalLB 로 바꿈
//  주소는 노드와 같은 네트워크에서 고르게 하고, 쓰기 전에 첫 관리 노드에서 ping 으로 비어 있는지 봄
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { z } from "zod"

import type { Dist } from "./distro"
import { DROP, inSubnet, ipNum, METALLB_IMAGES, type BuildInput } from "./plan"

export const LB_CHART = { url: "https://metallb.github.io/metallb", chart: "metallb", version: "0.16.2" }
export const LB_NS = "metallb-system"
export const LB_RELEASE = "metallb"
export const MAX_LB = 64

const ip = z.string().max(15).refine(v => ipNum(v) !== null)
export const lbInput = z.object({ from: ip, to: ip })
export type LbInput = z.infer<typeof lbInput>

const text = (n: number) => [24, 16, 8, 0].map(s => (n >>> s) & 255).join(".")
export const lbAddresses = (v: LbInput): string[] => { const [a, b] = [ipNum(v.from)!, ipNum(v.to)!]; return b < a || b - a >= MAX_LB ? [] : Array.from({ length: b - a + 1 }, (_, i) => text(a + i)) }

/** 고른 범위가 맞는지. 문제가 없으면 null (인터넷 없는 클러스터는 MetalLB 가 든 묶음이 있는지 따로 봄) */
export function lbProblem(v: LbInput, b: Pick<BuildInput, "nodes" | "gateway" | "prefix" | "vip">): { code: string; detail?: string } | null {
  const [a, z2] = [ipNum(v.from)!, ipNum(v.to)!]
  if (z2 < a) return { code: "lbOrder" }
  if (z2 - a >= MAX_LB) return { code: "lbTooMany", detail: String(MAX_LB) }
  const all = lbAddresses(v)
  const out = all.find(x => !inSubnet(x, b.gateway, b.prefix))
  if (out) return { code: "lbSubnet", detail: `${out} (${b.gateway}/${b.prefix})` }
  const taken = [...b.nodes.map(n => n.ip), ...(b.vip ? [b.vip] : []), b.gateway].filter(x => all.includes(x))
  if (taken.length) return { code: "lbTaken", detail: taken.join(", ") }

  return null
}

/** 쓰는 주소가 있으면 MOAVI_USED= 로 알림 (응답하지 않는 장비는 알 수 없음) */
export const pingScript = (ips: string[]) => `set -u
for ip in ${ips.map(x => { if (ipNum(x) === null) throw new Error("ip"); return x }).join(" ")}; do
  if ping -c 1 -W 1 "$ip" >/dev/null 2>&1; then echo "MOAVI_USED=$ip"; fi
done
`
/** k3s 의 servicelb 끄기: 다른 설정은 그대로 두고 덧붙임 */
export const LB_OFF_SCRIPT = `set -euo pipefail
umask 077
mkdir -p /etc/rancher/k3s/config.yaml.d
cat > /etc/rancher/k3s/config.yaml.d/moavi-lb.yaml <<'MOAVI_EOF'
disable+:
  - servicelb
MOAVI_EOF
systemctl restart k3s
`

export const lbObjects = (v: LbInput) => [
  { path: `/apis/metallb.io/v1beta1/namespaces/${LB_NS}/ipaddresspools/moavi-pool`, body: { apiVersion: "metallb.io/v1beta1", kind: "IPAddressPool", metadata: { name: "moavi-pool", namespace: LB_NS, labels: { "moavi.io/managed": "true" } }, spec: { addresses: [`${v.from}-${v.to}`], autoAssign: true } } },
  { path: `/apis/metallb.io/v1beta1/namespaces/${LB_NS}/l2advertisements/moavi-l2`, body: { apiVersion: "metallb.io/v1beta1", kind: "L2Advertisement", metadata: { name: "moavi-l2", namespace: LB_NS, labels: { "moavi.io/managed": "true" } }, spec: { ipAddressPools: ["moavi-pool"] } } },
]

/** 인터넷 없는 곳: 묶음의 차트를 씀. BGP 부품(frr-k8s)은 끔 — MOAVI 는 L2 로만 알리고, 그 이미지를 묶음에 담지 않음 */
export const LB_OFFLINE_VALUES = "frrk8s:\n  enabled: false\n"
/** 받은 MetalLB 이미지를 바로 불러들임. 노드가 다시 뜰 때도 읽도록 이미지 폴더에 둠 */
export const lbImportScript = (d: Dist) => {
  const ctr = d.id === "rke2" ? `${d.data}/bin/ctr --address /run/k3s/containerd/containerd.sock` : `${d.bin} ctr`

  return `set -euo pipefail
mkdir -p ${d.data}/agent/images
mv -f ${DROP}/${METALLB_IMAGES} ${d.data}/agent/images/${METALLB_IMAGES}
${ctr} -n k8s.io images import ${d.data}/agent/images/${METALLB_IMAGES} >&2
`
}
