// MOAVI: 표(MUI DataGrid) 한국어 문구
//  - 라이브러리 한국어 설정(koKR)은 쪽 표시를 "1–20 of 50" 처럼 of 로 씀 → "1–20 / 전체 50"
//  - 표에 localeText 를 따로 넘기면(예: 빈 표 문구 하나) 화면 설정의 한국어가 통째로 덮어써져 정렬·메뉴·쪽 표시가 영어가 됨
//    → 그런 표는 moaviGridText({ noRowsLabel: … }) 로 한국어 설정 위에 얹어서 넘김
//  - 작업 표시줄처럼 따로 만든 테마에는 moaviGridThemeKo 를 더함
import { koKR as gridKoKR } from '@mui/x-data-grid/locales'

type GridText = Record<string, unknown>

const n = (v: number) => Number(v).toLocaleString('ko-KR')

export const MOAVI_GRID_KO_TEXT: GridText = {
  ...((gridKoKR as any).components?.MuiDataGrid?.defaultProps?.localeText || {}),
  paginationDisplayedRows: ({ from, to, count, estimated }: { from: number; to: number; count: number; estimated?: number }) => {
    const total = count !== -1 ? n(count) : estimated && estimated > to ? `약 ${n(estimated)}` : `${n(to)} 이상`
    return `${n(from)}–${n(to)} / 전체 ${total}`
  },
}

export const moaviGridThemeKo = { components: { MuiDataGrid: { defaultProps: { localeText: MOAVI_GRID_KO_TEXT } } } }

function moaviLocale(): string {
  // 언어를 알 수 없으면(서버 렌더·시험 환경) 덮지 않음 — 화면 테마의 한국어 설정이 그대로 적용됨
  if (typeof document === 'undefined') return ''
  const c = /(?:^|;\s*)NEXT_LOCALE=([^;]+)/.exec(document.cookie)
  return (c && decodeURIComponent(c[1])) || document.documentElement.lang || ''
}

/** 표에 넘길 localeText: 한국어 화면이면 한국어 설정 위에 extra 를 얹음 */
export function moaviGridText(extra: GridText = {}, locale?: string): GridText {
  return (locale ?? moaviLocale()) === 'ko' ? { ...MOAVI_GRID_KO_TEXT, ...extra } : extra
}
