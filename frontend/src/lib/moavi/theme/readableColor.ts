// 글자로 쓰는 색이 라이트·다크 어느 바탕에서도 또렷하게 — 바탕과의 대비가 모자라면 색을 조금씩 진하게(라이트)·밝게(다크)
//  주색(색상 프리셋·브랜딩 색 포함)과 상태색(성공·경고·오류·정보)에 씀. rebrand-moavi.py 가 components/theme/index.jsx 에 연결
//  대비 기준은 WCAG AA 본문(4.5:1). 채운 칩·단추 위 글자(contrastText)는 흰색과 짙은 색 중 더 또렷한 쪽

const HEX = /^#?([0-9a-f]{6}|[0-9a-f]{3})$/i

export function parseHex(hex: string): [number, number, number] | null {
  const m = HEX.exec(hex.trim())

  if (!m) return null
  let h = m[1]

  if (h.length === 3) h = h.split('').map(c => c + c).join('')

  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]
}

const toHex = (rgb: number[]) => '#' + rgb.map(v => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('').toUpperCase()

function luminance([r, g, b]: number[]) {
  const f = (v: number) => {
    const s = v / 255

    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }

  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b)
}

export function contrastRatio(a: string, b: string): number {
  const x = parseHex(a)
  const y = parseHex(b)

  if (!x || !y) return 1
  const l1 = luminance(x)
  const l2 = luminance(y)

  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)
}

/** 모든 바탕(backgrounds)과의 대비가 min 이상이 될 때까지 색을 진하게(바탕이 밝을 때) 또는 밝게(바탕이 어두울 때). 이미 충분하면 그대로 */
export function readableOn(color: string, backgrounds: string[], min = 4.5): string {
  const rgb = parseHex(color)
  const bgs = backgrounds.filter(b => parseHex(b))

  if (!rgb || bgs.length === 0) return color
  const worst = (c: string) => Math.min(...bgs.map(b => contrastRatio(c, b)))

  if (worst(color) >= min) return color
  const darkBg = luminance(parseHex(bgs[0])!) < 0.18
  const target = darkBg ? [255, 255, 255] : [0, 0, 0]

  for (let t = 0.04; t <= 1; t += 0.04) {
    const c = toHex(rgb.map((v, i) => v + (target[i] - v) * t))

    if (worst(c) >= min) return c
  }

  return toHex(target)
}

/** 채운 바탕(색 칩·단추·배지) 위 글자색: 흰색이 굵은 글자 기준(3:1)을 넘으면 흰색, 아니면 짙은 남색
 *  — 다크 모드의 밝은 주색(파랑·빨강 등) 위에 남색 글자가 나와 어색하고 잘 안 보이던 것을 흰색으로 */
export const FILL_WHITE_MIN = 3

export function textOnFill(fill: string, dark = '#0B1530'): string {
  return contrastRatio('#FFFFFF', fill) >= FILL_WHITE_MIN ? '#FFFFFF' : dark
}

/** 테마 팔레트용 한 벌: main 은 바탕 위 글자로 읽히는 색, contrastText 는 main 을 채운 칩·단추 위 글자 */
export function readablePaletteColor(base: string, backgrounds: string[]) {
  const main = readableOn(base, backgrounds)

  return { main, contrastText: textOnFill(main) }
}

// 상태색 원래 값 (colorSchemes 의 기본) — 라이트·다크 모두 같은 데서 출발해 바탕에 맞춤
export const MOAVI_STATUS_BASE = {
  success: '#16A34A',
  warning: '#D97706',
  error: '#DC2626',
  info: '#0284C7'
} as const

// 다크 바탕(카드·페이지)
export const MOAVI_DARK_BACKGROUNDS = ['#0E1E42', '#081530']

/**
 * 화면이 변수로 정한 상태 글자색(예: score >= 80 ? '#16A34A' : …)을 라이트·다크 모두 4.5:1 이상으로.
 * hex 일 때만 그 모드 본문 글자색과 섞고(색 55%), 테마 키·inherit·undefined 같은 다른 값은 그대로 돌려줍니다.
 */
export function moaviText<T>(c: T): T | string {
  if (typeof c !== 'string' || !/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(c)) return c
  const l = luminance(parseHex(c) as number[])

  // 흰색·옅은 색(색 바탕·어두운 툴팁 위 글자)과 검정은 그대로
  return l > 0.45 || l < 0.01 ? c : `color-mix(in srgb, ${c} 55%, var(--mui-palette-text-primary))`
}
