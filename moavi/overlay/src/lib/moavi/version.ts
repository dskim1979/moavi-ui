// MOAVI 화면에 보이는 제품 버전 (정보 창·로그인 화면·화면 아래 문구)
//  정식 릴리스 태그 빌드(moavi-v1.2.0 → NEXT_PUBLIC_APP_VERSION=1.2.0)는 그 번호,
//  그 밖의 빌드(main = 'dev', 시험 태그 = 'test-…')는 마지막 정식 릴리스 번호를 보여 줌
//  → 릴리스할 때 MOAVI_RELEASE_VERSION 을 새 번호로 (release.sh --promote … --version X.Y.Z 와 같게)
//  기반(ProxCenter) 버전·빌드 이름은 화면에 내지 않음 — 지원 번들·버전 확인 API 는 원래 값(APP_VERSION)을 그대로 씀
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/ 로 복사합니다. 수정은 moavi/overlay 에서.

export const MOAVI_RELEASE_VERSION = '1.1.0'

const BUILD = process.env.NEXT_PUBLIC_APP_VERSION || ''
const IS_RELEASE = /^\d+\.\d+\.\d+$/.test(BUILD)

/** 화면에 보이는 버전 (예: '1.1.0') */
export const MOAVI_VERSION = IS_RELEASE ? BUILD : MOAVI_RELEASE_VERSION

/** 정식 릴리스가 아닌 빌드의 이름 (시험 빌드 'test-…', main 'dev') — 정식이면 빈 문자열 */
export const MOAVI_BUILD_NAME = IS_RELEASE ? '' : BUILD
