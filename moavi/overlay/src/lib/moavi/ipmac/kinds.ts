// MOAVI 하이퍼바이저 구분 — 이름 · 로고 · 색 (IP·MAC 관리 탭과 네트워크 구성 구성도·네트워크 탭이 같이 씀)
//  로고는 인벤토리 트리·대시보드 하이퍼바이저 위젯과 같은 그림
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/ipmac/ 로 복사합니다. 수정은 moavi/overlay 에서.

export type IpMacKind = 'pve' | 'vmware' | 'hyperv' | 'nutanix' | 'xcpng'

export const KIND_ORDER: IpMacKind[] = ['pve', 'vmware', 'hyperv', 'nutanix', 'xcpng']

export const KIND_LABEL: Record<IpMacKind, string> = {
  pve: 'Proxmox VE', vmware: 'VMware', hyperv: 'Hyper-V', nutanix: 'Nutanix', xcpng: 'Citrix XenServer',
}

export const KIND_LOGO: Record<IpMacKind, string> = {
  pve: '/images/proxmox-logo.svg', vmware: '/images/esxi-logo.svg', hyperv: '/images/hyperv-logo.svg',
  nutanix: '/images/nutanix-logo.svg', xcpng: '/images/xcpng-logo.svg',
}

export const KIND_COLOR: Record<IpMacKind, string> = {
  pve: '#E57000', vmware: '#1D8CD9', hyperv: '#00A4EF', nutanix: '#7855FA', xcpng: '#D2232A',
}

export function kindOf(type: string): IpMacKind {
  return (KIND_ORDER as string[]).includes(type) ? (type as IpMacKind) : 'vmware'
}
