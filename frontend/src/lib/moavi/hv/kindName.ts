// 하이퍼바이저 종류 이름 — 화면(대시보드 카드 · 관제 화면 · 호스트 보기)에서 같은 이름으로
//  시트릭스(XenServer)는 XCP-ng 와 같은 연결 방식(XAPI)이라 종류가 같음 → 서버가 알려 준 제품 이름으로 구분
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/hv/ 로 복사합니다. 수정은 moavi/overlay 에서.

const NAME: Record<string, string> = { vmware: 'VMware', hyperv: 'Hyper-V', nutanix: 'Nutanix', xcpng: 'XCP-ng' }

export function hvKindName(c: { type?: string; monitor?: { hosts?: Array<{ product?: string | null }> } | null }): string {
  const type = c.type ?? 'vmware'
  if (type === 'xcpng' && /xenserver|citrix/i.test(c.monitor?.hosts?.[0]?.product ?? '')) return 'Citrix XenServer'

  return NAME[type] ?? type
}
