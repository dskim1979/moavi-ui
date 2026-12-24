// The bodies of the alias and IP set entry writes, checked before anything is sent (a CIDR Proxmox would refuse came
// back as a 500 with its English text), and the known Proxmox refusals of those writes answered with a code and a
// Korean message instead of a 500.
import { NextResponse } from 'next/server'

import { OBJECT_NAME_RE, validAliasCidr, validIpsetEntry } from './objectValidate'

const refuse = (code: string, error: string) => NextResponse.json({ error, code }, { status: 400 })

/** The 400 of an alias body, or null. `create`: the name is in the body too. */
export function aliasBodyRefusal(body: any, create: boolean): NextResponse | null {
  if (create && !(typeof body?.name === 'string' && OBJECT_NAME_RE.test(body.name))) {
    return refuse('INVALID_NAME', '이름은 영문자로 시작하고 영문자·숫자·-·_ 만 쓸 수 있습니다 (64자까지).')
  }
  if (!validAliasCidr(body?.cidr)) return refuse('INVALID_CIDR', 'IP 주소 또는 CIDR(예: 10.0.0.0/24)을 입력하세요.')
  return null
}

/** The 400 of an IP set entry body, or null. */
export function ipsetEntryRefusal(body: any): NextResponse | null {
  if (!validIpsetEntry(body?.cidr)) return refuse('INVALID_CIDR', 'IP 주소, CIDR(예: 10.0.0.0/24) 또는 별칭 이름을 입력하세요.')
  return null
}

/**
 * A known refusal of Proxmox (or of the orchestrator relaying it) as a 4xx with a code and a Korean message; null for
 * any other error, which the route answers as before.
 */
export function knownObjectWriteError(error: unknown): NextResponse | null {
  const message = String((error as any)?.message ?? '')
  const lower = message.toLowerCase()
  if (/already exist|duplicate/.test(lower)) {
    return NextResponse.json({ error: '같은 이름이나 항목이 이미 있습니다.', code: 'EXISTS' }, { status: 409 })
  }
  if (/value does not look like|invalid format|parameter verification failed|not a valid/.test(lower)) {
    return NextResponse.json({ error: `Proxmox가 값을 받아들이지 않았습니다: ${message.slice(0, 300)}`, code: 'INVALID' }, { status: 400 })
  }
  return null
}
