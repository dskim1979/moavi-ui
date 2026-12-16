'use client'

/**
 * A change saved through MOAVI is recorded by the engine before the save
 * answers (see poke.ts). This lets an open change list fetch again right then,
 * instead of on its next 30 s refresh.
 */
const EVENT = 'moavi:changes-saved'
const MARK = '__moaviChangesWatch'
const SAVED = /^\/api\/v1\/connections\/[^/]+\/(.*\/)?(firewall|config|guests|nodes)\b/

export function watchSaves(): void {
  if (typeof window === 'undefined') return
  const current = window.fetch as typeof fetch & { [MARK]?: true }

  if (current[MARK]) return
  const wrapped = (async (...args: Parameters<typeof fetch>) => {
    const res = await current(...args)

    try {
      const req = args[0] instanceof Request ? args[0] : null
      const method = (args[1]?.method || req?.method || 'GET').toUpperCase()
      const url = new URL(req ? req.url : String(args[0]), window.location.href)

      if (method !== 'GET' && res.ok && url.origin === window.location.origin && SAVED.test(url.pathname)) {
        window.dispatchEvent(new Event(EVENT))
      }
    } catch {
      // only a hint for the change list
    }

    return res
  }) as typeof fetch & { [MARK]?: true }

  wrapped[MARK] = true
  window.fetch = wrapped
}

export function onChangesSaved(fn: () => void): () => void {
  if (typeof window === 'undefined') return () => {}
  window.addEventListener(EVENT, fn)

  return () => window.removeEventListener(EVENT, fn)
}
