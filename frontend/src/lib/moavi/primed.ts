// MOAVI 먼저 보내는 요청 — 화면이 열릴 때 수십 개 요청이 몰리므로, 첫 화면에 꼭 필요한 것은 HTML 이 도착하자마자 보냄
//  (dashboard)/layout.jsx 가 primeScript 를 넣고, 화면의 fetcher 가 takePrimed 로 한 번만 꺼내 씀. 없거나 실패했으면 평소처럼 새로 요청
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/ 로 복사합니다. 수정은 moavi/overlay 에서.

const MAX_AGE_MS = 15_000

/** 대시보드가 먼저 받을 주소 — 부르는 쪽(주석)의 주소와 같아야 함. 화면은 아래 것들을 차례로 기다렸다가 숫자를 부르므로 함께 보냄 */
export const HOME_FIRST = [
  '/api/v1/dashboard?fast=1', // hooks/useDashboard.ts
  '/api/v1/moavi/hv?partial=1', // components/moavi/vmware/vmwareModel.ts
  '/api/v1/rbac/effective', // contexts/RBACContext.tsx
  '/api/v1/auth/me/tenants', // contexts/TenantContext.tsx
  '/api/v1/app/status', // components/OnboardingGuard.tsx
  '/api/v1/vdcs', // hooks/useMyVdcs.ts
  '/api/v1/dashboard/layout', // components/dashboard/WidgetGrid.jsx
  '/api/v1/dashboard/layout?list=true',
]

type Primed = Record<string, { at: number; res: Promise<Response | null> } | undefined>

/** 서버가 HTML 에 넣는 짧은 스크립트 — path 화면으로 바로 들어왔을 때만 보냄 */
export function primeScript(path: string, urls: string[]): string {
  const list = JSON.stringify(urls).replace(/</g, '\\u003c')
  return `(function(){if(location.pathname!==${JSON.stringify(path).replace(/</g, '\\u003c')})return;var p=window.__moaviPrimed=window.__moaviPrimed||{};${list}.forEach(function(u){p[u]={at:Date.now(),res:fetch(u,{cache:'no-store'}).catch(function(){return null})}})})()`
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

/** 미리 보낸 것이 있으면 그 응답, 없거나 실패했으면 원래대로 fetch (부르는 때와 인자도 그대로) */
export function primedFetch(url: string, init?: RequestInit): Promise<Response> {
  const go = () => (init ? fetch(url, init) : fetch(url))
  const hit = takePrimed(url)
  return hit ? hit.then(res => res ?? go()) : go()
}
