// MOAVI: 한글 이름 아바타 — 이니셜(앞 두 글자) 대신 이름 전체를 보통 글자 크기로,
// 원 대신 가로로 늘어나는 둥근 사각형으로 표시 (예: '김대성')
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/ 로 복사합니다. 수정은 moavi/overlay 에서.

const KOREAN_NAME = /^[가-힣]{2,4}$/

export const isKoreanName = (name?: string | null): boolean => !!name && KOREAN_NAME.test(name.trim())

/** 아바타 sx 에 마지막으로 펼쳐 넣음: sx={{ ...기존, ...moaviNameAvatarSx(user?.name, 32) }} */
export function moaviNameAvatarSx(name?: string | null, size?: number): Record<string, unknown> {
  if (!isKoreanName(name)) return {}
  const large = (size ?? 40) >= 80

  return {
    width: 'auto !important',
    minWidth: size ? `${size}px` : '40px',
    px: large ? 3 : 1.25,
    borderRadius: large ? '28px' : '10px',
    whiteSpace: 'nowrap',
    ...(large ? {} : { fontSize: '0.8125rem !important' }),
  }
}
