// 예전 주소 /storage/shared → 스토리지 화면의 공유 스토리지 탭 (메뉴 항목은 없음 — 스토리지 화면 안에서 씀)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/app/(dashboard)/storage/shared/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { redirect } from 'next/navigation'

export default function MoaviSharedStorageRedirect() {
  redirect('/storage/overview?tab=san')
}
