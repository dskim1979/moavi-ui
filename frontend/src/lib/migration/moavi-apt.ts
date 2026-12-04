// MOAVI: Proxmox 노드에 패키지를 설치할 때 노드의 다른 깨진 패키지에 막히지 않게
//  반쯤 설치된 채 깨진 패키지(예: 커널과 안 맞는 nvidia-kernel-dkms)가 있으면 apt 는 그것까지 설정하려다 실패로 끝남
//  → apt 가 실패해도 필요한 패키지가 제대로 깔렸으면 성공, 아니면 그 패키지만 apt-get download + dpkg -i (다른 패키지는 건드리지 않음)
//  셸 함수 정의(MOAVI_APT_FNS) 뒤에 `moavi_apt <패키지…>` 로 씀. 필요한 패키지가 끝내 없으면 1 을 돌려줌 (set -e 면 거기서 멈춤)
// 이 파일은 MOAVI 가 더한 것 (frontend 에 직접, overlay 아님).

export const MOAVI_APT_FNS = [
  `moavi_pkg_ok() { dpkg-query -W -f='\${Status}' "$1" 2>/dev/null | grep -q "install ok installed"; }`,
  `moavi_apt() { apt-get install -y "$@" && return 0; local p; for p in "$@"; do moavi_pkg_ok "$p" && continue; echo "moavi: $p not configured by apt (another package on this node is broken); installing it alone with dpkg"; (cd /tmp && rm -f "$p"_*.deb && apt-get download "$p" && dpkg -i "$p"_*.deb) || return 1; moavi_pkg_ok "$p" || return 1; done; echo "moavi: apt reported errors from other packages on this node (left as they are); the packages needed here are installed"; }`,
]

/** 한 줄 스크립트용 (세미콜론으로 이음) */
export const moaviAptInline = () => MOAVI_APT_FNS.join("; ") + "; "
