// MOAVI VMware 콘솔 — 버전 판정·티켓 해석·중계 주소·텍스트 입력(타이핑)·인증서 지문 확인
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/vmware/ 로 복사합니다. 수정은 moavi/overlay 에서.
import { createRequire } from 'node:module'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { consoleSupport, normalizeThumbprint, parseVersion, parseWebmksTicket, webmksUrl } from './console'

const nodeRequire = createRequire(import.meta.url)
const FE = path.resolve(__dirname, '..', '..', '..', '..')

describe('consoleSupport', () => {
  it('ESXi 버전별 지원 구분', () => {
    expect(consoleSupport('7.0.3')).toBe('verified')
    expect(consoleSupport('7.0.2')).toBe('supported')
    expect(consoleSupport('6.7.0')).toBe('supported')
    expect(consoleSupport('8.0.3')).toBe('supported')
    expect(consoleSupport('6.5.0')).toBe('unverified')
    expect(consoleSupport('9.0.0')).toBe('unverified')
    expect(consoleSupport('6.0.0')).toBe('unsupported')
    expect(consoleSupport('5.5.0')).toBe('unsupported')
    expect(consoleSupport('')).toBe('unknown')
    expect(parseVersion('8.0')).toEqual([8, 0, 0])
  })
})

describe('parseWebmksTicket / webmksUrl', () => {
  const xml = (inner: string) => `<soapenv:Envelope><soapenv:Body><AcquireTicketResponse xmlns="urn:vim25"><returnval>${inner}</returnval></AcquireTicketResponse></soapenv:Body></soapenv:Envelope>`

  it('티켓·호스트·포트·지문을 읽고 wss 주소를 만듦', () => {
    const t = parseWebmksTicket(xml('<ticket>abc/def+1</ticket><cfgFile>[ds] vm/vm.vmx</cfgFile><host>esx01.lab</host><port>443</port><sslThumbprint>AB:CD:EF</sslThumbprint>'))
    expect(t).toMatchObject({ ticket: 'abc/def+1', host: 'esx01.lab', port: 443, sslThumbprint: 'AB:CD:EF' })
    expect(webmksUrl(t!, 'fallback')).toBe('wss://esx01.lab:443/ticket/abc%2Fdef%2B1')
  })

  it('티켓에 url 이 있으면 그대로, host 가 없으면 대신할 호스트', () => {
    const withUrl = parseWebmksTicket(xml('<ticket>t1</ticket><url>wss://10.0.0.5/ticket/t1</url>'))!
    expect(webmksUrl(withUrl, 'x')).toBe('wss://10.0.0.5/ticket/t1')
    const noHost = parseWebmksTicket(xml('<ticket>t2</ticket>'))!
    expect(noHost.port).toBe(443)
    expect(webmksUrl(noHost, '192.168.0.20')).toBe('wss://192.168.0.20:443/ticket/t2')
    expect(webmksUrl(noHost, 'fe80::1')).toBe('wss://[fe80::1]:443/ticket/t2')
  })

  it('티켓이 없거나 호스트가 이상하면 거절', () => {
    expect(parseWebmksTicket(xml('<host>x</host>'))).toBeNull()
    expect(parseWebmksTicket('<fault/>')).toBeNull()
    expect(() => webmksUrl({ ticket: 't', host: 'evil host/../', port: 443, sslThumbprint: '', url: '' }, '')).toThrow()
    expect(() => webmksUrl({ ticket: 't', host: '', port: 443, sslThumbprint: '', url: '' }, '')).toThrow()
  })

  it('지문은 대문자 16진수만', () => {
    expect(normalizeThumbprint('ab:cd:0f')).toBe('ABCD0F')
  })
})

describe('텍스트 입력 (public/novnc/moavi-typetext.js)', () => {
  const tt = nodeRequire(path.join(FE, 'public/novnc/moavi-typetext.js'))

  it('대문자·윗글쇠 기호는 Shift 와 함께, 줄바꿈은 Enter, 한글은 건너뜀', () => {
    const p = tt.plan('aB!\r\n한')
    expect(p.skipped).toBe(1)
    expect(p.groups).toHaveLength(4)
    expect(p.groups[0]).toEqual([{ keysym: 0x61, code: 'KeyA', down: true }, { keysym: 0x61, code: 'KeyA', down: false }])
    expect(p.groups[1].map((s: any) => [s.keysym, s.down])).toEqual([[0xffe1, true], [0x42, true], [0x42, false], [0xffe1, false]])
    expect(p.groups[2][1]).toEqual({ keysym: 0x21, code: 'Digit1', down: true })
    expect(p.groups[3][0]).toEqual({ keysym: 0xff0d, code: 'Enter', down: true })
  })

  it('type 은 글자마다 보내고, cancel 하면 멈춤', async () => {
    const sent: any[] = []
    const rfb = { sendKey: (k: number, c: string, d: boolean) => sent.push([k, c, d]) }
    const job = tt.type(rfb, 'ab', { delayMs: 0 })
    expect(await job.done).toBe(2)
    expect(sent).toHaveLength(4)
    const sent2: any[] = []
    const job2 = tt.type({ sendKey: (...a: any[]) => sent2.push(a) }, 'abcdef', { delayMs: 5 })
    job2.cancel()
    expect(await job2.done).toBeLessThan(6)
  })
})

describe('ws-proxy 인증서 지문 확인', () => {
  const proxy = nodeRequire(path.join(FE, 'ws-proxy.js'))
  it('SHA-1·SHA-256 지문을 길이로 구분해 비교', () => {
    const cert = { fingerprint: 'AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99:AA:BB:CC:DD', fingerprint256: '01:'.repeat(31) + '01' }
    expect(proxy.certMatchesThumbprint(cert, 'aa:bb:cc:dd:ee:ff:00:11:22:33:44:55:66:77:88:99:aa:bb:cc:dd')).toBe(true)
    expect(proxy.certMatchesThumbprint(cert, '01'.repeat(32))).toBe(true)
    expect(proxy.certMatchesThumbprint(cert, 'AA:BB')).toBe(false)
    expect(proxy.certMatchesThumbprint(null, 'AA')).toBe(false)
    expect(proxy.certMatchesThumbprint(cert, '')).toBe(false)
  })
})
