// 하이퍼바이저 종류 이름 — 대시보드 카드 · 관제 화면에서 같은 이름으로
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/hv/ 로 복사합니다. 수정은 moavi/overlay 에서.

const NAME: Record<string, string> = { vmware: 'VMware', hyperv: 'Hyper-V', nutanix: 'Nutanix', xcpng: 'Citrix XenServer' }

export const hvKindName = (c: { type?: string }): string => NAME[c.type ?? 'vmware'] ?? c.type ?? ''
