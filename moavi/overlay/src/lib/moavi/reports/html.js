// MOAVI 한국형 보고서 — 화면·AI 도구가 쓰는 보고서 종류·양식·분량 이름표
//  보고서 수집·작성(공문서 형식 HTML)·변환은 MOAVI 엔진 (moavi/docs/engine-separation.md 5b-2, POST /moavi/reports)
//  여기는 선택지 문구만 (operations/reports/page.tsx · lib/moavi/ai/tools.ts)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/reports/ 로 복사합니다. 수정은 moavi/overlay 에서.

//  양식(style): 'public' 공공기관(공문서 개조식 □○-, Ⅰ·Ⅱ, 붙임, '끝.', 명조 본문) · 'corporate' 민간기업(비즈니스 보고서: 고딕 본문, ■•–, 1·2, 부록)
//  분량(detail): 'full' 상세 · 'brief' 요약(1~2쪽 — 핵심 지표·요지·점검 결과·조치, 붙임·상세 표 없음)
export const REPORT_STYLES = {
  public: { label: '공공기관', desc: '공문서 개조식(□ ○ -), Ⅰ·Ⅱ 목차, 붙임, \'끝.\' 표시, 명조 본문', en: { label: 'Public sector', desc: 'Korean government document style' } },
  corporate: { label: '민간기업', desc: '비즈니스 보고서(■ • –), 1·2 목차, 부록, 고딕 본문', en: { label: 'Corporate', desc: 'Business report style' } },
}
export const REPORT_DETAILS = {
  full: { label: '상세', desc: '전체 현황·상세 표·붙임', en: { label: 'Full', desc: 'All sections, detailed tables and appendices' } },
  brief: { label: '요약 (1~2쪽)', desc: '핵심 지표·요지·점검 결과·조치 — 기관장·경영진 보고용', en: { label: 'Brief (1–2 pages)', desc: 'Key figures, summary, findings and actions — for executives' } },
}
export const REPORT_TYPES = {
  ops: {
    title: '가상화 인프라 운영 현황 보고',
    short: '운영 현황 보고',
    desc: '구성·자원 사용·백업·점검 결과와 조치 계획을 한 번에 정리한 종합 보고서',
    en: { title: 'Virtualization Infrastructure Operations Report', short: 'Operations report', desc: 'Configuration, resource usage, backups, findings and action plan in one report' },
  },
  resource: {
    title: '가상화 자원 사용 현황 및 증설 검토',
    short: '자원 사용 현황',
    desc: 'CPU·메모리·스토리지 사용률과 할당률, 증설 필요 여부 검토',
    en: { title: 'Resource Usage and Capacity Review', short: 'Resource usage', desc: 'CPU, memory and storage usage and allocation, with an expansion review' },
  },
  sizing: {
    title: '가상서버 자원 사용 분석 및 하드웨어 사이징',
    short: '자원 사용·사이징',
    desc: 'VM·노드·클러스터의 실제 CPU·메모리·IOPS·대역폭(평균·p95·최대)과 동시 사용 최대로 본 권장 하드웨어 사양',
    en: { title: 'VM Resource Usage Analysis and Hardware Sizing', short: 'Usage and sizing', desc: 'Actual CPU, memory, IOPS and bandwidth of VMs, nodes and clusters (average, p95, peak) and the hardware the concurrent peak calls for' },
  },
  asset: {
    title: '가상서버 자원 현황(대장)',
    short: '가상서버 대장',
    desc: '가상서버(VM·컨테이너) 목록과 자원 할당 내역 — 정보자원 현황 관리용',
    en: { title: 'Virtual Server Inventory', short: 'VM inventory', desc: 'List of virtual servers (VMs and containers) with allocated resources' },
  },
}

/** 보고서 종류 문구 (locale 'en' 이면 영문) */
export function typeText(type, locale) {
  const t = REPORT_TYPES[type] || REPORT_TYPES.ops
  return locale === 'en' ? t.en : { title: t.title, short: t.short, desc: t.desc }
}

