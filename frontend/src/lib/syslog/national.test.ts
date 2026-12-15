// MOAVI 국가용 ③ — syslog 는 TLS(인증서 확인)로만: UDP·TCP·검증 끄기는 보내지도 저장하지도 않음
import { describe, expect, it } from 'vitest'

import { sendOnce, SyslogSender, tlsOptionsFor } from './transport'
import { SYSLOG_POLICY, syslogDestinationRefusal, type SyslogDestination } from './types'

const base: SyslogDestination = {
  id: 'd', name: 'SIEM', enabled: true, host: '127.0.0.1', port: 6514, transport: 'tls', format: 'rfc5424',
  framing: 'newline', facility: 13, categories: [], tls: { verify: true, ca: '', serverName: '' },
}

describe('syslog TLS 전용 (국가용 ③)', () => {
  it('정책은 켜져 있음', () => expect(SYSLOG_POLICY.nationalTlsOnly).toBe(true))
  it('UDP·TCP·검증 끄기는 거절, TLS+확인은 통과', () => {
    expect(syslogDestinationRefusal({ ...base, transport: 'udp' })).toMatch(/TLS/)
    expect(syslogDestinationRefusal({ ...base, transport: 'tcp' })).toMatch(/TLS/)
    expect(syslogDestinationRefusal({ ...base, tls: { ...base.tls, verify: false } })).toMatch(/TLS/)
    expect(syslogDestinationRefusal(base)).toBeNull()
  })
  it('검증 끄기로 저장된 예전 설정도 연결할 때는 인증서 확인', () => {
    expect(tlsOptionsFor({ ...base, tls: { ...base.tls, verify: false } }).rejectUnauthorized).toBe(true)
  })
  it('UDP 대상은 보내지 않고 실패로 기록, 시험 보내기도 거절', async () => {
    const s = new SyslogSender({ ...base, transport: 'udp', port: 514 })
    s.send('x')
    expect(s.status.sent).toBe(0)
    expect(s.status.lastError).toMatch(/TLS/)
    s.close()
    expect(await sendOnce({ ...base, transport: 'udp', port: 514 }, 'x')).toEqual({ ok: false, error: expect.stringMatching(/TLS/) })
  })
})
