// MOAVI 릴리스 이력 — GET /api/v1/moavi/releases (정보 창의 '릴리스 이력')
//   원래 화면(AboutDialog)은 사용자 브라우저가 api.github.com 을 직접 불러, 사내망·프록시로 막히거나
//   같은 공인 IP 의 비인증 호출 한도(시간당 60회)에 걸리면 목록이 조용히 비었음
//   → 서버가 공개 설치 저장소(GITHUB_REPO)의 릴리스(설치된 버전과 같은 줄만 — lib/moavi/releaseLine.ts)를 받아 10분 보관, 격리망 설치(PROXCENTER_OFFLINE)면 부르지 않음
// moavi/scripts/rebrand-moavi.py 가 frontend/src/app/api/v1/moavi/releases/ 로 복사하고, AboutDialog 가 이 주소를 부르도록 바꿉니다.

import { NextResponse } from "next/server"

import { getServerSession } from "next-auth"

import { authOptions } from "@/lib/auth/config"
import { GITHUB_REPO } from "@/config/version"
import { releasesOnLine } from "@/lib/moavi/releaseLine"
import { MOAVI_VERSION } from "@/lib/moavi/version"
import { isOfflineMode } from "@/lib/offline"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

type Release = { tag_name: string; published_at: string; html_url: string; body: string }

const CACHE_MS = 10 * 60_000
let cache: { at: number; releases: Release[] } | null = null

export async function GET() {
  const session = await getServerSession(authOptions)
  if (!session?.user) return NextResponse.json([], { status: 401 })
  if (isOfflineMode()) return NextResponse.json([])
  if (cache && Date.now() - cache.at < CACHE_MS) return NextResponse.json(cache.releases)

  try {
    const res = await fetch(`https://api.github.com/repos/${GITHUB_REPO}/releases?per_page=50`, {
      headers: { Accept: "application/vnd.github.v3+json", "User-Agent": "MOAVI" },
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    })
    if (!res.ok) return NextResponse.json(cache?.releases ?? [])
    const data = await res.json()
    const releases: Release[] = releasesOnLine<any>(Array.isArray(data) ? data : [], MOAVI_VERSION)
      .slice(0, 10)
      .map((r: any) => ({ tag_name: r.tag_name, published_at: r.published_at, html_url: r.html_url, body: r.body || "" }))
    cache = { at: Date.now(), releases }
    return NextResponse.json(releases)
  } catch {
    // GitHub 에 닿지 않으면 지난번 목록(없으면 빈 목록) — 화면은 이력만 비고 나머지는 그대로
    return NextResponse.json(cache?.releases ?? [])
  }
}
