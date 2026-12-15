// MOAVI: 감사기록 검색 조건·정렬 (국가용 7.2.2 — 여러 조건, 모든 조건(AND)/하나라도(OR), 서버 정렬)
//  lib/audit/index.ts 의 getAuditLogs 가 씀 (moavi/scripts/rebrand-moavi.py MOAVI-NATIONAL-3)
//  기간은 항상 AND(검색 범위), 나머지 조건은 match 에 따라 AND/OR. 검색어(search)는 따로 AND.
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/audit/ 로 복사합니다. 수정은 moavi/overlay 에서.

export type AuditMatch = "all" | "any"

export const AUDIT_SORT_FIELDS: Record<string, string> = {
  timestamp: "timestamp",
  user_email: "userEmail",
  action: "action",
  category: "category",
  resource: "resourceName",
  status: "status",
  ip_address: "ipAddress",
}

/** 조건 목록 → where 에 붙일 것. 조건이 없으면 null */
export function combineConditions(conds: Record<string, unknown>[], match: AuditMatch | undefined): Record<string, unknown> | null {
  if (!conds.length) return null
  if (conds.length === 1) return conds[0]
  return match === "any" ? { OR: conds } : { AND: conds }
}

/** 정렬: 허용한 열만, 그 외는 시각 내림차순. 같은 값이면 시각 내림차순으로 이어서 */
export function auditOrderBy(sort?: string | null, order?: string | null): Record<string, "asc" | "desc">[] {
  const field = sort && Object.prototype.hasOwnProperty.call(AUDIT_SORT_FIELDS, sort) ? AUDIT_SORT_FIELDS[sort] : undefined
  const dir: "asc" | "desc" = order === "asc" ? "asc" : "desc"
  if (!field || field === "timestamp") return [{ timestamp: dir }]
  return [{ [field]: dir }, { timestamp: "desc" }]
}

/** 문자열 조건 — 빈 값·너무 긴 값은 무시 */
export function textParam(v: string | null | undefined, max = 200): string | undefined {
  const s = (v ?? "").trim()
  return s && s.length <= max ? s : undefined
}
