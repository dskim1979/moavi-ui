// MOAVI: 컴플라이언스(해외 보안 프레임워크 점검) 기능은 한국형 제품에서 제외 — 주소로 들어오면 대시보드로 이동
// moavi/scripts/rebrand-moavi.py 가 frontend/src/app/(dashboard)/security/compliance/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { redirect } from 'next/navigation'

export default function CompliancePage() {
  redirect('/home')
}
