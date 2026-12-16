// MOAVI 버전 줄 — 1.1.x 는 GS 인증용, 1.2.x 는 민간용 (moavi/docs/release-lines.md)
//  업데이트 알림·릴리스 이력은 설치된 버전과 같은 줄(앞 두 자리)의 릴리스만 봄 → 두 줄이 서로의 업데이트로 보이지 않음
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/ 로 복사합니다. 수정은 moavi/overlay 에서.

export type ReleaseLike = { tag_name?: string | null; draft?: boolean }

const TAG = /^(?:moavi-)?v?(\d+)\.(\d+)\.(\d+)(?:-[0-9A-Za-z.-]+)?$/

function parts(version: string): number[] | null {
  const m = TAG.exec(version)

  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null
}

/** 설치된 버전과 같은 줄의 공개된 릴리스만, 새 것부터 ('미리 보기'로 올린 것도 — 민간용은 그렇게 올림) */
export function releasesOnLine<T extends ReleaseLike>(releases: T[], version: string): T[] {
  const own = parts(version)

  if (!own) return []

  return releases
    .map(r => ({ r, v: parts(r.tag_name || '') }))
    .filter((x): x is { r: T; v: number[] } => !x.r.draft && !!x.v && x.v[0] === own[0] && x.v[1] === own[1])
    .sort((a, b) => b.v[2] - a.v[2])
    .map(x => x.r)
}
