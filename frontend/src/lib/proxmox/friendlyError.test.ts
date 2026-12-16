import { describe, expect, it } from 'vitest'

import { friendlyPveError } from './friendlyError'

describe('friendlyPveError', () => {
  it('a locked VM says which job holds it', () => {
    expect(friendlyPveError('PVE 500 /nodes/a/qemu/123/config: {"message":"VM is locked (backup)\\n","data":null}'))
      .toBe('VM이 잠겨 있습니다 (백업 진행 중). 그 작업이 끝난 뒤 다시 시도하세요.')
  })

  it('a port without a protocol asks for the protocol', () => {
    expect(friendlyPveError('PVE 400 /nodes/a/qemu/1/firewall/rules: {"data":null,"message":"Parameter verification failed.\\n","errors":{"proto":"missing property - \'dport\' requires this property"}}'))
      .toBe('포트를 지정하려면 프로토콜(TCP 또는 UDP)을 선택하세요.')
  })

  it('other PVE answers keep their message without the path and JSON', () => {
    expect(friendlyPveError('PVE 500 /x: {"message":"storage full","data":null}')).toBe('storage full')
  })

  it('anything else is left as it is', () => {
    expect(friendlyPveError(new Error('네트워크 오류'))).toBe('네트워크 오류')
  })
})

describe('friendlyNetworkError', () => {
  it('a name that does not resolve says so, keeping the code', async () => {
    const { friendlyNetworkError } = await import('./friendlyError')

    expect(friendlyNetworkError('getaddrinfo ENOTFOUND example.invalid'))
      .toBe('주소를 찾을 수 없습니다 (example.invalid) — 호스트 이름과 DNS를 확인하세요. [getaddrinfo ENOTFOUND example.invalid]')
  })

  it('an unknown error is left as it is', async () => {
    const { friendlyNetworkError } = await import('./friendlyError')

    expect(friendlyNetworkError('HTTP 404')).toBe('HTTP 404')
  })
})
