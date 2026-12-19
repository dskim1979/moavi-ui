// MOAVI 쿠버네티스 만들기 — 단계 이름 (lib/moavi/kube/build/store.ts 의 STEPS 와 같은 순서)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.
export const STEP_LIST: [string, string, string][] = [
  ['image', '이미지 받기', 'Image'], ['vms', 'VM 만들기', 'VMs'], ['boot', '부팅과 준비', 'Boot'], ['first', '첫 관리 노드', 'First node'],
  ['servers', '나머지 관리 노드', 'Management'], ['workers', '작업 노드', 'Workers'], ['ready', '정상 확인', 'Check'], ['register', 'MOAVI 에 등록', 'Register'],
]

/** 클러스터를 손보는 일의 부분들. 서버(care.ts)가 끝낸 부분에 붙이는 이름과 같음.
 *  lbRestart: 외부 주소를 처음 정하는 k3s 만 관리 노드를 다시 시작함 (servicelb 끄기) */
type Job = { kind: 'remove'; node: string; deleteVm: boolean } | { kind: 'replace'; node: string } | { kind: 'lb' } | { kind: 'upgrade' } | { kind: 'backup' } | { kind: 'harden' } | { kind: 'restore' }
export function jobParts(job: Job, nodes: { name: string; role: string }[], t: (ko: string, en: string) => string, offline = false, lbRestart = true): [string, string][] {
  const servers = nodes.filter(n => n.role === 'server')
  const each = (list: { name: string }[]): [string, string][] => list.map(n => [`node:${n.name}`, n.name])
  if (job.kind === 'upgrade') return [['snapshot', t('etcd 백업', 'etcd backup')], ...each(servers), ...each(nodes.filter(n => n.role === 'worker'))]
  if (job.kind === 'remove') return [['drain', t('파드 옮기기', 'Move pods')], ['leave', t('쿠버네티스 지우기', 'Remove Kubernetes')], ...(job.deleteVm ? [['vm', t('VM 지우기', 'Delete the VM')] as [string, string]] : []), ['node', t('목록에서 빼기', 'Take off the list')]]
  if (job.kind === 'replace') return [['drain', t('파드 옮기기', 'Move pods')], ['leave', t('쿠버네티스 지우기', 'Remove Kubernetes')], ['vm', t('고장 난 VM 지우기', 'Delete the broken VM')], ['node', t('목록에서 빼기', 'Take off the list')]]
  // 인터넷 없는 곳: 묶음의 MetalLB 이미지를 노드마다 보냄
  if (job.kind === 'lb') return [['check', t('주소가 비어 있는지 확인', 'Check the addresses are free')], ...(lbRestart ? each(servers) : []), ...(offline ? nodes.map(n => [`images:${n.name}`, t(`${n.name} 에 MetalLB 이미지`, `MetalLB images to ${n.name}`)] as [string, string]) : []), ['metallb', t('MetalLB 설치', 'Install MetalLB')], ['pool', t('주소 풀 만들기', 'Create the pool')]]
  if (job.kind === 'harden') return [['enable', t('암호화 준비', 'Prepare encryption')], ...each(servers), ['rotate', t('Secret 다시 암호화', 'Re-encrypt secrets')], ...servers.map(n => [`again:${n.name}`, t(`${n.name} 다시 시작`, `Restart ${n.name}`)] as [string, string]), ...nodes.filter(n => n.role === 'worker').map(n => [`worker:${n.name}`, n.name] as [string, string]), ['check', t('확인', 'Check')]]
  if (job.kind === 'backup') return each(servers)

  return [['snapshot', t('지금 상태 백업', 'Back up the present')], ...servers.slice(1).map(n => [`stop:${n.name}`, t(`${n.name} 멈추기`, `Stop ${n.name}`)] as [string, string]), ['reset', t('되돌리기', 'Restore')], ...each(servers.slice(1)), ...each(nodes.filter(n => n.role === 'worker'))]
}
