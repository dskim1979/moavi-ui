// MOAVI 쿠버네티스 만들기 — 배포판: k3s(가벼움, 기본) 또는 RKE2(보안 인증·정부 기관용 쿠버네티스, etcd·관리 부품이 정적 파드)
//  둘 다 같은 회사의 같은 설정 방식(config.yaml·config.yaml.d·registries.yaml·manifests 폴더·etcd-snapshot·secrets-encrypt)이라
//  다른 것은 폴더·실행 파일·서비스 이름·관리 노드끼리 붙는 포트·설치 스크립트뿐 → 여기 한곳에 모음
//  화면과 서버가 함께 씀 (Node 전용 모듈을 쓰지 않음)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

export const DISTROS = ["k3s", "rke2"] as const
export type Distro = (typeof DISTROS)[number]

export interface Dist {
  id: Distro
  /** 화면에 보이는 이름 */
  label: string
  /** 설정 폴더 (config.yaml, config.yaml.d, registries.yaml) */
  etc: string
  /** 자료 폴더 (server/manifests, server/db, server/logs) */
  data: string
  /** etcd-snapshot · secrets-encrypt · --version 을 하는 실행 파일 */
  bin: string
  /** 관리 노드에서 쓰는 kubectl (관리자 권한) */
  kubectl: string
  /** systemd 서비스 */
  unit: { server: string; worker: string }
  /** 새 노드가 붙는 포트 (k3s 는 API 와 같은 6443, RKE2 는 따로 9345) */
  join: number
  /** 설치 스크립트 */
  get: string
  /** 나와 있는 버전 목록 (채널) */
  channels: string
  /** 정한 버전의 모양: v1.33.5+k3s1 · v1.33.5+rke2r1 */
  version: RegExp
  /** 작업 노드에서 지우는 스크립트 */
  uninstall: string
}

export const DIST: Record<Distro, Dist> = {
  k3s: {
    id: "k3s", label: "k3s", etc: "/etc/rancher/k3s", data: "/var/lib/rancher/k3s", bin: "/usr/local/bin/k3s", kubectl: "/usr/local/bin/k3s kubectl",
    unit: { server: "k3s", worker: "k3s-agent" }, join: 6443, get: "https://get.k3s.io", channels: "https://update.k3s.io/v1-release/channels",
    version: /^v1\.\d{1,3}\.\d{1,3}\+k3s\d{1,2}$/, uninstall: "/usr/local/bin/k3s-agent-uninstall.sh",
  },
  rke2: {
    id: "rke2", label: "RKE2", etc: "/etc/rancher/rke2", data: "/var/lib/rancher/rke2", bin: "/usr/local/bin/rke2",
    kubectl: "/var/lib/rancher/rke2/bin/kubectl --kubeconfig /etc/rancher/rke2/rke2.yaml",
    unit: { server: "rke2-server", worker: "rke2-agent" }, join: 9345, get: "https://get.rke2.io", channels: "https://update.rke2.io/v1-release/channels",
    version: /^v1\.\d{1,3}\.\d{1,3}\+rke2r\d{1,2}$/, uninstall: "/usr/local/bin/rke2-uninstall.sh",
  },
}
export const K3S = DIST.k3s
export const RKE2 = DIST.rke2

/** 기록에 배포판이 없으면 k3s (RKE2 를 넣기 전에 만든 클러스터) */
export const distOf = (v: { distro?: Distro | null } | null | undefined): Dist => DIST[v?.distro ?? "k3s"]
/** 노드가 알려 주는 kubelet 버전으로 (v1.33.5+rke2r1) */
export const distOfVersion = (version: string): Distro | null => (/\+rke2r\d/.test(version) ? "rke2" : /\+k3s\d/.test(version) ? "k3s" : null)
