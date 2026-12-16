// MOAVI 판 구분 — Enterprise 전용 MOAVI 기능(GPU 관리 등)의 라이선스 판정 (화면·서버 공용, React 없음)
//  라이선스에는 MOAVI 기능 항목이 따로 없음 → 모든 Enterprise 판(enterprise·enterprise_plus)에 들어 있는 항목으로 판정
//   = 유효한 Enterprise 라이선스(만료 아님). 커뮤니티판(orchestrator 없음)·라이선스 없음·만료면 꺼짐
//  화면: useLicense().hasFeature(MOAVI_ENTERPRISE_FEATURE) / EnterpriseGuard requiredFeature 로
//  서버: requireFeature(MOAVI_ENTERPRISE_FEATURE) (lib/auth/requireEnterprise — 판정 실패 시 막음)
//  메뉴: moaviMenu.js 의 ENTERPRISE_ONLY (JS 라 값을 그대로 씀 — 바꾸면 같이)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/ 로 복사합니다. 수정은 moavi/overlay 에서.

// MOAVI 로컬 엔진(lib/moavi/drs)이 켜져 있으면 'drs'·'gpu_management' 는 라이선스 없이도 켜짐(lib/license/features.ts
// effectiveHasFeature) → 이 판정을 쓰는 MOAVI GPU 기능도 커뮤니티판에서 열림. MOAVI_DRS_ENGINE=off 면 원래대로 Enterprise 전용
export const MOAVI_ENTERPRISE_FEATURE = "gpu_management"

// 쿠버네티스: 어느 판에도 들어 있지 않은 별도 라이선스 (엔터프라이즈에 더하는 옵션). 메뉴는 moaviMenu.js 에 값을 그대로 씀
export const MOAVI_KUBERNETES_FEATURE = "kubernetes"
