// MOAVI 쿠버네티스 관리 — 나와 있는 k3s·RKE2 버전 (공식 채널 목록, 부 버전마다 최신 하나). 인터넷이 없으면 null
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { fetchJson } from "../helm/source"
import { K3S, type Dist } from "./distro"

const cache = new Map<string, { at: number; list: string[] }>()

export async function releasedVersions(dist: Dist = K3S): Promise<string[] | null> {
  const kept = cache.get(dist.id)
  if (kept && Date.now() - kept.at < 3600_000) return kept.list
  try {
    const d = await fetchJson(dist.channels)
    const list = (d?.data ?? []).filter((c: any) => /^v1\.\d+$/.test(String(c?.name)) || c?.name === "stable").map((c: any) => String(c.latest ?? "")).filter((v: string) => dist.version.test(v)) as string[]
    const row = { at: Date.now(), list: [...new Set(list)] }
    cache.set(dist.id, row)

    return row.list
  } catch { return kept?.list ?? null }
}
