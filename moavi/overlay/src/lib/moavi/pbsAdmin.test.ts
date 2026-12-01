import { describe, expect, it } from 'vitest'

import {
  findRemoteFor, isValidAuthId, isValidComment, isValidDatastoreName, isValidDatastorePath, pbsEndpoint, splitPbsToken,
} from './pbsAdmin'

describe('입력 검사', () => {
  it('데이터스토어 이름은 PBS 규칙을 따름', () => {
    expect(isValidDatastoreName('backup-main')).toBe(true)
    expect(isValidDatastoreName('ab')).toBe(false)
    expect(isValidDatastoreName('a'.repeat(33))).toBe(false)
    expect(isValidDatastoreName('-bad')).toBe(false)
    expect(isValidDatastoreName('a/b')).toBe(false)
    expect(isValidDatastoreName('백업저장소')).toBe(false)
  })

  it('경로는 절대 경로만, 상위 이동·제어 문자·루트 거부', () => {
    expect(isValidDatastorePath('/mnt/datastore/main')).toBe(true)
    expect(isValidDatastorePath('mnt/data')).toBe(false)
    expect(isValidDatastorePath('/')).toBe(false)
    expect(isValidDatastorePath('/mnt/../etc')).toBe(false)
    expect(isValidDatastorePath('/mnt/a\nb')).toBe(false)
    expect(isValidDatastorePath('/mnt/a..b')).toBe(true)
  })

  it('설명은 한 줄 128자', () => {
    expect(isValidComment('주간 보관용')).toBe(true)
    expect(isValidComment('a'.repeat(129))).toBe(false)
    expect(isValidComment('a\nb')).toBe(false)
  })

  it('토큰 ID 형식', () => {
    expect(isValidAuthId('sync@pbs!repl')).toBe(true)
    expect(isValidAuthId('sync@pbs')).toBe(true)
    expect(isValidAuthId('sync')).toBe(false)
    expect(isValidAuthId('sync@pbs!a b')).toBe(false)
  })
})

describe('splitPbsToken', () => {
  it('ID 와 비밀값으로 나눔', () => {
    expect(splitPbsToken('moavi@pbs!mgmt:abc-123')).toEqual({ authId: 'moavi@pbs!mgmt', secret: 'abc-123' })
  })

  it('비밀값에 콜론이 있어도 첫 콜론에서만 나눔', () => {
    expect(splitPbsToken('moavi@pbs!mgmt:a:b')).toEqual({ authId: 'moavi@pbs!mgmt', secret: 'a:b' })
  })

  it('토큰 형식이 아니면 null', () => {
    expect(splitPbsToken('root@pam:password')).toBeNull()
    expect(splitPbsToken('moavi@pbs!mgmt:')).toBeNull()
    expect(splitPbsToken('nocolon')).toBeNull()
  })
})

describe('pbsEndpoint', () => {
  it('주소에서 host·port', () => {
    expect(pbsEndpoint('https://pbs.local:8007')).toEqual({ host: 'pbs.local', port: 8007 })
    expect(pbsEndpoint('https://pbs.local:8007/')).toEqual({ host: 'pbs.local', port: 8007 })
    expect(pbsEndpoint('https://[2001:db8::1]:8007')).toEqual({ host: '2001:db8::1', port: 8007 })
  })

  it('포트 없는 https 는 8007 이 아니라 443', () => {
    expect(pbsEndpoint('https://pbs.example.com')).toEqual({ host: 'pbs.example.com', port: 443 })
  })

  it('경로가 붙었거나 https 가 아니면 null', () => {
    expect(pbsEndpoint('https://proxy/pbs')).toBeNull()
    expect(pbsEndpoint('http://pbs:8007')).toBeNull()
    expect(pbsEndpoint('nonsense')).toBeNull()
    expect(pbsEndpoint(undefined)).toBeNull()
  })
})

describe('findRemoteFor', () => {
  const remotes = [{ name: 'a', host: 'PBS1.local' }, { name: 'b', host: 'pbs2.local', port: 8443 }]

  it('host 는 대소문자 무시, 비어 있는 port 는 8007', () => {
    expect(findRemoteFor(remotes, { host: 'pbs1.local', port: 8007 })?.name).toBe('a')
  })

  it('port 가 다르면 다른 서버', () => {
    expect(findRemoteFor(remotes, { host: 'pbs2.local', port: 8007 })).toBeUndefined()
    expect(findRemoteFor(remotes, { host: 'pbs2.local', port: 8443 })?.name).toBe('b')
  })
})
