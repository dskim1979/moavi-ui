// 기존 탭 주소를 같은 페이지의 카드로 연결한다.
export type MoaviTopoView = 'infra' | 'network' | 'ipam'

export function viewOf(raw: string | null): MoaviTopoView {
  return raw === 'ipam' || raw === 'network' ? raw : 'infra'
}
