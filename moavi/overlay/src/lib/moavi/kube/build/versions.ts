// MOAVI 쿠버네티스 관리 — 나와 있는 k3s 버전 (공식 채널 목록, 부 버전마다 최신 하나). 인터넷이 없으면 null
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { fetchJson } from "../helm/source"
import { VERSION } from "./plan"

let kept: { at: number; list: string[] } | null = null

export async function releasedVersions(): Promise<string[] | null> {
  if (kept && Date.now() - kept.at < 3600_000) return kept.list
  try {
    const d = await fetchJson("https://update.k3s.io/v1-release/channels")
    const list = (d?.data ?? []).filter((c: any) => /^v1\.\d+$/.test(String(c?.name)) || c?.name === "stable").map((c: any) => String(c.latest ?? "")).filter((v: string) => VERSION.test(v)) as string[]
    kept = { at: Date.now(), list: [...new Set(list)] }

    return kept.list
  } catch { return kept?.list ?? null }
}
