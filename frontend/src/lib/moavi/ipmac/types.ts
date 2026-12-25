// MOAVI IP·MAC 관리 — 다른 하이퍼바이저(VMware · Hyper-V · Nutanix · Citrix XenServer) 주소 읽기의 공통 모양
//  하이퍼바이저마다 lib/moavi/ipmac/<kind>.ts 하나: 호스트와 VM 의 네트워크 카드(MAC · IP · 연결된 네트워크)를 읽기만 함
//  id 는 하이퍼바이저 현황(lib/moavi/hv, VmwMonitor)의 hosts[].mor · vms[].mor 와 같은 값 → API 가 현황(이름·전원·CPU·메모리)과 합침
//  IP 는 게스트 도구(VMware Tools · Hyper-V 통합 서비스 · Nutanix Guest Tools · XenServer VM Tools)가 알려 준 것만. 지어내지 않음
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/ipmac/ 로 복사합니다. 수정은 moavi/overlay 에서.

export type HvNic = {
  /** AA:BB:CC:DD:EE:FF 형식 (모르면 '') */
  mac: string
  /** 이 카드의 IP (게스트 도구·호스트 설정이 알려 준 것, 루프백·링크 로컬 제외) */
  ips: string[]
  /** 연결된 네트워크 이름 (포트 그룹 · 가상 스위치 · 서브넷 · 네트워크), 모르면 '' */
  network: string
  /** 카드 이름 (Network adapter 1 · vmk0 · vmnic0 · eth0 …), 모르면 '' */
  label: string
  /** 호스트 카드 종류: 'mgmt' 관리용 가상 카드(vmk 등) · 'phys' 물리 카드. VM 카드는 비움 */
  role?: 'mgmt' | 'phys'
}

export type HvAddrHost = { id: string; name: string; nics: HvNic[] }
export type HvAddrVm = { id: string; name: string; hostId: string; nics: HvNic[] }
export type HvAddresses = { hosts: HvAddrHost[]; vms: HvAddrVm[] }
