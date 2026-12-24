// MOAVI: 다른 하이퍼바이저(VMware·Hyper-V·Nutanix·Citrix XenServer) route 의 오류 응답
//  서버에 닿지 못한 것(주소·포트·인증서·네트워크)은 502 와 한국어 안내, 그 밖은 500 과 원래 이유
//  예전에는 모두 500 과 영어 원문("fetch failed")이었음
import { NextResponse } from 'next/server'

const NET = /fetch failed|ECONNREFUSED|ECONNRESET|ETIMEDOUT|ENOTFOUND|EHOSTUNREACH|ENETUNREACH|EAI_AGAIN|socket hang up|timed? ?out|aborted|certificate|self[- ]signed|UND_ERR/i

export function isHvUnreachable(e: unknown): boolean {
  const err = e as { message?: string; code?: string; cause?: { code?: string; message?: string } } | null
  const text = [err?.message, err?.code, err?.cause?.code, err?.cause?.message].filter(Boolean).join(' ')
  return NET.test(text)
}

export function hvRouteError(e: unknown) {
  if (isHvUnreachable(e)) {
    return NextResponse.json(
      { error: '하이퍼바이저 서버에 연결할 수 없습니다. 연결 설정의 주소·포트·인증서와 네트워크를 확인하세요.', code: 'HV_UNREACHABLE' },
      { status: 502 },
    )
  }
  const err = e as { message?: string } | null
  return NextResponse.json({ error: err?.message || String(e) }, { status: 500 })
}
