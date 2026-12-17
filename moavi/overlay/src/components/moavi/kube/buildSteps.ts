// MOAVI 쿠버네티스 만들기 — 단계 이름 (lib/moavi/kube/build/store.ts 의 STEPS 와 같은 순서)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.
export const STEP_LIST: [string, string, string][] = [
  ['image', '이미지 받기', 'Image'], ['vms', 'VM 만들기', 'VMs'], ['boot', '부팅과 준비', 'Boot'], ['first', '첫 관리 노드', 'First node'],
  ['servers', '나머지 관리 노드', 'Management'], ['workers', '작업 노드', 'Workers'], ['ready', '정상 확인', 'Check'], ['register', 'MOAVI 에 등록', 'Register'],
]
