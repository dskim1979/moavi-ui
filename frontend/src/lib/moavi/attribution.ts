// 화면의 오픈소스 고지 (AGPL-3.0 제5조 d '적절한 법적 고지') — 정보 창에만 표시 (로그인 화면에는 넣지 않음)
//  MOAVI 화면은 ProxCenter(AGPL-3.0) 포크 — 원저작자·라이선스·보증 없음을 알리고 오픈소스 고지·화면 소스 링크를 함께
// overlay 파일은 rebrand 의 'ProxCenter → MOAVI' 단어 치환 뒤에 복사되므로 이 문구는 원문 그대로 남음
export const moaviLegalNotice = (en: boolean) =>
  en
    ? 'The MOAVI web interface is based on the open-source ProxCenter (AGPL-3.0), modified by MAKUS SYSTEMS Co., Ltd. This interface software is provided under the AGPL-3.0, without warranty.'
    : 'MOAVI 화면은 오픈소스 ProxCenter(AGPL-3.0)를 바탕으로 (주)매커스시스템즈가 수정한 것입니다. 이 화면 소프트웨어는 보증 없이 AGPL-3.0에 따라 제공됩니다.'

/** @deprecated 예전 기술 크레딧 (원제작자 계약 전제) — 더 쓰지 않음. 옛 기반 버전 패치 호환용으로만 남김 */
export const MOAVI_TECH_CREDIT = ''
