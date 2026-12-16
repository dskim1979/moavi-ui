/**
 * PVE answers in English, often as the raw `PVE 500 /path: {json}` the proxy
 * passes through. The cases a user meets in everyday work get a Korean
 * sentence that says what to do; anything else keeps PVE's own message
 * (without the request path and JSON wrapping).
 */
const LOCK_KO: Record<string, string> = {
  backup: '백업',
  snapshot: '스냅샷',
  'snapshot-delete': '스냅샷 삭제',
  rollback: '스냅샷 복원',
  migrate: '이관',
  clone: '복제',
  create: '생성',
  disk: '디스크 작업',
  suspending: '일시 중지',
  suspended: '일시 중지',
}

export function friendlyPveError(raw: unknown): string {
  const text = String((raw as any)?.message ?? raw ?? '')

  const lock = text.match(/VM is locked \(([^)]+)\)/i)

  if (lock) {
    const what = LOCK_KO[lock[1]] || lock[1]

    return `VM이 잠겨 있습니다 (${what} 진행 중). 그 작업이 끝난 뒤 다시 시도하세요.`
  }

  if (/'dport' requires this property|'sport' requires this property|requires option 'proto'/i.test(text)) {
    return '포트를 지정하려면 프로토콜(TCP 또는 UDP)을 선택하세요.'
  }

  if (/timeout|timed out/i.test(text) && /^PVE \d+/.test(text)) {
    return 'Proxmox 응답이 늦어 처리하지 못했습니다. 잠시 뒤 다시 시도하세요.'
  }

  // `PVE 500 /nodes/x/qemu/1/config: {"message":"...","data":null}` → the message alone
  const wrapped = text.match(/^PVE \d+ [^:]+: (\{.*\})$/s)

  if (wrapped) {
    try {
      const j = JSON.parse(wrapped[1])
      const errors = j?.errors && typeof j.errors === 'object' ? Object.entries(j.errors).map(([k, v]) => `${k}: ${v}`).join(', ') : ''
      const msg = String(j?.message || '').trim()

      if (msg || errors) return [msg, errors].filter(Boolean).join(' — ')
    } catch {
      // not JSON after all: fall through
    }
  }

  return text
}
