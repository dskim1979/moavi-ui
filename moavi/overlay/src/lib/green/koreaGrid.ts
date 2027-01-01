// MOAVI: 대한민국 국가 전력 배출계수(kgCO₂eq/kWh = tCO₂eq/MWh)
//
// 2023년도 값 0.4173 — 기후에너지환경부가 2025-12-18 공표(국가 온실가스 통계 관리위원회 확정).
// 2025-12 부터 매년 갱신되므로 새 값이 나오면 이 숫자만 바꾼다(예전 고시값 0.4594 는 2026-12 까지 씀).
//
// 'korea_ets' 프리셋을 고른 데이터센터·설정은 저장된 숫자 대신 늘 이 값을 따른다 — 그래야 계수가
// 갱신될 때 이미 저장된 곳도 손대지 않고 최신 값으로 계산된다. 예전의 중복 항목 'south_korea'(0.415)
// 도 같은 대한민국 프리셋으로 읽는다. 직접 입력(custom)·다른 나라는 저장된 값을 그대로 쓴다.
export const KOREA_GRID_CO2 = 0.4173

export function isKoreaPreset(preset: string | null | undefined): boolean {
  return preset === 'korea_ets' || preset === 'south_korea'
}

/** 대한민국 프리셋이면 최신 국가 계수와 'korea_ets' 로, 아니면 그대로 돌려준다. */
export function normalizeKoreaCo2<T extends string | null | undefined>(
  preset: T,
  co2Factor: number,
): { preset: T | 'korea_ets'; co2Factor: number } {
  return isKoreaPreset(preset) ? { preset: 'korea_ets', co2Factor: KOREA_GRID_CO2 } : { preset, co2Factor }
}
