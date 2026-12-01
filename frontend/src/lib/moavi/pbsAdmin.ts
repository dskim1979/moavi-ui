// MOAVI 백업 인프라 설정의 입력 검사와 PBS 원격 판정 (서버·화면 공용, 순수 함수)
//  규칙은 PBS 의 스키마와 같게 둠: 이름 PROXMOX_SAFE_ID 3~32자, 설명 한 줄 128자, 경로는 절대 경로
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/ 로 복사합니다. 수정은 moavi/overlay 에서.

export const PBS_DEFAULT_PORT = 8007

const SAFE_ID = /^[A-Za-z0-9_][A-Za-z0-9._-]*$/
const CONTROL = /[\u0000-\u001f\u007f]/
const AUTH_ID = /^[^\s:!@]+@[^\s:!@]+(![^\s:!@]+)?$/

function isSafeId(value: unknown): value is string {
  return typeof value === 'string' && value.length >= 3 && value.length <= 32 && SAFE_ID.test(value)
}

export const isValidDatastoreName = isSafeId
export const isValidRemoteName = isSafeId

export function isValidDatastorePath(value: unknown): value is string {
  if (typeof value !== 'string' || value.length < 2 || value.length > 4096) return false
  if (!value.startsWith('/') || CONTROL.test(value)) return false

  return !value.split('/').includes('..')
}

export function isValidComment(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 128 && !CONTROL.test(value)
}

export function isValidAuthId(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 256 && AUTH_ID.test(value)
}

/** 저장된 PBS 토큰(user@realm!tokenid:secret)을 원격 등록에 쓰는 두 값으로 나눔 */
export function splitPbsToken(apiToken: string): { authId: string; secret: string } | null {
  const at = apiToken.indexOf(':')

  if (at <= 0 || at === apiToken.length - 1) return null
  const authId = apiToken.slice(0, at)

  if (!authId.includes('!') || !isValidAuthId(authId)) return null

  return { authId, secret: apiToken.slice(at + 1) }
}

/** 연결 주소에서 PBS 원격의 host·port 를 얻음. 경로가 붙은 주소(프록시 뒤)는 PBS 원격으로 표현할 수 없어 null */
export function pbsEndpoint(baseUrl: unknown): { host: string; port: number } | null {
  if (typeof baseUrl !== 'string') return null
  let url: URL

  try {
    url = new URL(baseUrl)
  } catch {
    return null
  }
  if (url.protocol !== 'https:' || url.pathname.replace(/\/+$/, '') !== '') return null

  return { host: url.hostname.replace(/^\[|\]$/g, ''), port: url.port ? Number(url.port) : 443 }
}

type RemoteRow = { name: string; host?: string; port?: number }

/** 같은 서버를 가리키는 PBS 원격 찾기. 원격의 port 를 비우면 PBS 는 8007 을 씀 */
export function findRemoteFor<T extends RemoteRow>(remotes: readonly T[], endpoint: { host: string; port: number }): T | undefined {
  const host = endpoint.host.toLowerCase()

  return remotes.find(r => String(r.host ?? '').toLowerCase() === host && (r.port ?? PBS_DEFAULT_PORT) === endpoint.port)
}
