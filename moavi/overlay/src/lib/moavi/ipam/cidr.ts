// MOAVI IP 관리 — IPv4 서브넷 계산 (IP·MAC 관리 탭의 '서브넷·예약')
//  화면과 서버가 같이 씀. 순수 함수만
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/ipam/ 로 복사합니다. 수정은 moavi/overlay 에서.

/** 등록할 수 있는 가장 큰 서브넷 (/16 = 65,534 개) */
export const MIN_PREFIX = 16

export function ipToInt(ip: string): number | null {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(String(ip ?? '').trim())
  if (!m) return null
  const p = m.slice(1).map(Number)
  if (p.some(x => x > 255) || m.slice(1).some(x => x.length > 1 && x.startsWith('0'))) return null
  return ((p[0] << 24) >>> 0) + (p[1] << 16) + (p[2] << 8) + p[3]
}

export function intToIp(n: number): string {
  return [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.')
}

export type Cidr = { network: number; prefix: number; first: number; last: number; size: number; text: string }

/** '192.168.10.0/24' → 범위. 네트워크 주소가 아닌 값(192.168.10.5/24)도 받아서 맞춤 */
export function parseCidr(text: string): Cidr | null {
  const m = /^\s*([\d.]+)\s*\/\s*(\d{1,2})\s*$/.exec(String(text ?? ''))
  if (!m) return null
  const ip = ipToInt(m[1])
  const prefix = Number(m[2])
  if (ip === null || prefix < 0 || prefix > 32) return null
  const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0
  const network = (ip & mask) >>> 0
  const broadcast = (network | (~mask >>> 0)) >>> 0
  // /31 · /32 는 네트워크·브로드캐스트 주소를 따로 빼지 않음
  const first = prefix >= 31 ? network : network + 1
  const last = prefix >= 31 ? broadcast : broadcast - 1
  return { network, prefix, first, last, size: last - first + 1, text: `${intToIp(network)}/${prefix}` }
}

export function inCidr(c: Cidr, ip: string | number): boolean {
  const n = typeof ip === 'number' ? ip : ipToInt(ip)
  return n !== null && n >= c.first && n <= c.last
}

export function overlaps(a: Cidr, b: Cidr): boolean {
  const aEnd = a.prefix >= 31 ? a.last : a.last + 1
  const bEnd = b.prefix >= 31 ? b.last : b.last + 1
  return a.network <= bEnd && b.network <= aEnd
}

/** 쓰지 않은 첫 주소 (게이트웨이·이미 쓰는 주소 건너뜀). 없으면 null */
export function nextFree(c: Cidr, used: Set<number>, gateway?: string | null): string | null {
  const gw = gateway ? ipToInt(gateway) : null
  for (let n = c.first; n <= c.last; n++) {
    if (n === gw || used.has(n)) continue
    return intToIp(n)
  }
  return null
}

export function compareIp(a: string, b: string): number {
  return (ipToInt(a) ?? 0) - (ipToInt(b) ?? 0)
}
