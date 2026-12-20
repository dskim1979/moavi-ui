// MOAVI 먼저 보내는 요청 — 화면이 열릴 때 수십 개 요청이 몰리므로, 첫 화면에 꼭 필요한 것은 HTML 이 도착하자마자 보냄
//  대시보드(home/layout)가 primeScript 를 넣고, 화면의 fetcher 가 takePrimed 로 한 번만 꺼내 씀. 없거나 실패했으면 평소처럼 새로 요청
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/ 로 복사합니다. 수정은 moavi/overlay 에서.

const MAX_AGE_MS = 15_000

type Primed = Record<string, { at: number; res: Promise<Response | null> } | undefined>

/** 서버가 HTML 에 넣는 짧은 스크립트 */
export function primeScript(urls: string[]): string {
  const list = JSON.stringify(urls).replace(/</g, '\\u003c')
  return `(function(){var p=window.__moaviPrimed=window.__moaviPrimed||{};${list}.forEach(function(u){p[u]={at:Date.now(),res:fetch(u,{cache:'no-store'}).catch(function(){return null})}})})()`
}

/** 미리 보낸 요청의 응답 (한 번만). 없거나 오래됐으면 null */
export function takePrimed(url: string): Promise<Response | null> | null {
  if (typeof window === 'undefined') return null
  const all = (window as any).__moaviPrimed as Primed | undefined
  const hit = all?.[url]
  if (!hit) return null
  delete all![url]
  return Date.now() - hit.at < MAX_AGE_MS ? hit.res : null
}

/** 미리 보낸 것이 있으면 그 응답, 없으면 새로 요청 */
export async function primedFetch(url: string): Promise<Response> {
  return (await takePrimed(url)) ?? fetch(url, { cache: 'no-store' })
}
