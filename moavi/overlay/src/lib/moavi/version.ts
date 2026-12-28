// MOAVI 화면에 보이는 제품 버전 (정보 창·로그인 화면·화면 아래 문구)
//  정식 릴리스 태그 빌드(moavi-v1.2.2 → NEXT_PUBLIC_APP_VERSION=1.2.2)는 그 번호,
//  그 밖의 빌드(main = 'dev', 시험 태그 = 'test-…')는 마지막 정식 릴리스 번호를 보여 줌
//  → 릴리스할 때 MOAVI_RELEASE_VERSION 을 새 번호로 (release.sh --promote … --version X.Y.Z 와 같게)
//  기반(ProxCenter) 버전·빌드 이름은 화면에 내지 않음 — 지원 번들·버전 확인 API 는 원래 값(APP_VERSION)을 그대로 씀
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/ 로 복사합니다. 수정은 moavi/overlay 에서.

export const MOAVI_RELEASE_VERSION = '1.2.2' // 민간용 1.2.x (GS 인증용은 1.1.x — moavi/docs/release-lines.md)

/**
 * GS 인증 판(1.1.x) 화면 범위 — 시험 범위에 없는 기능은 화면에서 숨김 (TTA-26-03298 3차 결함 4)
 *  지금 숨기는 것: 설정 > 인프라 > 가상 데이터센터의 스토리지 정책 · 테넌트 네트워크 · EVPN 존 · 사용량 기록 · vDC 간 이동
 *  코드 · API 는 그대로이고, 1.2 (MOAVI_RELEASE_VERSION 1.2.x) 에서는 모두 보임
 */
export const MOAVI_GS_SCOPE = MOAVI_RELEASE_VERSION.startsWith('1.1.')

const BUILD = process.env.NEXT_PUBLIC_APP_VERSION || ''
const IS_RELEASE = /^\d+\.\d+\.\d+$/.test(BUILD)

/** 화면에 보이는 버전 (예: '1.1.0') */
export const MOAVI_VERSION = IS_RELEASE ? BUILD : MOAVI_RELEASE_VERSION

/** 정식 릴리스가 아닌 빌드의 이름 (시험 빌드 'test-…', main 'dev') — 정식이면 빈 문자열 */
export const MOAVI_BUILD_NAME = IS_RELEASE ? '' : BUILD

// 국가용 5.1.2 — 제품의 유일한 식별 정보: 버전 + 빌드 번호(빌드 일시 UTC + 짧은 커밋)
//  같은 버전 번호로 다시 빌드해도 빌드 번호가 달라 서로 다른 빌드가 같은 값으로 보이지 않음.
//  CI 가 이미지에 넣는 값이라 화면·설정에서 바꿀 수 없음 (Dockerfile ARG BUILD_DATE·GIT_SHA)
const BUILD_DATE = process.env.NEXT_PUBLIC_BUILD_DATE || ''
const BUILD_SHA = (process.env.NEXT_PUBLIC_GIT_SHA || '').slice(0, 7)

/** 빌드 번호 (예: '20261215.0905-bb38470') — CI 밖에서 만든 이미지는 'local' */
export const MOAVI_BUILD_ID = [BUILD_DATE, BUILD_SHA].filter(Boolean).join('-') || 'local'

/** 정식이 아닌 빌드는 정식 번호를 빌려 쓰지 않음 (예: '1.1.0', '1.1.0-dev', '1.1.0-test-vmware') */
export const MOAVI_VERSION_LABEL = IS_RELEASE ? BUILD : `${MOAVI_RELEASE_VERSION}-${BUILD || 'dev'}`

/** 화면에 보이는 식별 정보 (예: '1.1.0 · 20261215.0905-bb38470') */
export const MOAVI_VERSION_FULL = `${MOAVI_VERSION_LABEL} · ${MOAVI_BUILD_ID}`
