import { describe, expect, it } from 'vitest'

import { setCryptoFailureSink, type CryptoFailure } from '@/lib/moavi/keys/cryptoFailure'

import { BACKUP_FORMAT, EnvelopeError, openBackup, sealBackup } from './envelope'

const payload = { migration: '20261023120000_x', tables: { tenants: [{ id: 'default', name: 'Provider' }] } }

describe('backup envelope', () => {
  it('round-trips the payload and keeps only the header readable', async () => {
    const raw = await sealBackup(payload, 'correct horse battery', '1.4.12', new Date('2026-10-25T08:00:00Z'))
    const envelope = JSON.parse(raw)

    expect(envelope.format).toBe(BACKUP_FORMAT)
    expect(envelope.createdAt).toBe('2026-10-25T08:00:00.000Z')
    expect(envelope.appVersion).toBe('1.4.12')
    expect(raw).not.toContain('Provider')

    const opened = await openBackup(raw, 'correct horse battery')
    expect(opened.payload).toEqual(payload)
    expect(opened.appVersion).toBe('1.4.12')
  })

  it('tells a wrong passphrase from a file that is not a backup', async () => {
    const raw = await sealBackup(payload, 'correct horse battery', '1.4.12')

    await expect(openBackup(raw, 'wrong passphrase!')).rejects.toMatchObject({ code: 'wrong-passphrase' })
    await expect(openBackup('not json', 'x')).rejects.toMatchObject({ code: 'invalid-file' })
    await expect(openBackup('{"format":"something-else"}', 'x')).rejects.toBeInstanceOf(EnvelopeError)
    await expect(openBackup(JSON.stringify({ ...JSON.parse(raw), version: 99 }), 'x')).rejects.toMatchObject({ code: 'unsupported-version' })
  })

  it('refuses KDF parameters that would exhaust the server', async () => {
    const raw = JSON.parse(await sealBackup(payload, 'correct horse battery', '1.4.12'))
    raw.kdf.N = 1 << 24

    await expect(openBackup(JSON.stringify(raw), 'correct horse battery')).rejects.toMatchObject({ code: 'invalid-file' })
  })

  it('rejects a file whose ciphertext was tampered with', async () => {
    const raw = JSON.parse(await sealBackup(payload, 'correct horse battery', '1.4.12'))
    raw.data = Buffer.from('tampered').toString('base64')

    await expect(openBackup(JSON.stringify(raw), 'correct horse battery')).rejects.toMatchObject({ code: 'wrong-passphrase' })
  })

  it('rejects a file whose authentication tag was truncated', async () => {
    const raw = JSON.parse(await sealBackup(payload, 'correct horse battery', '1.4.12'))
    raw.tag = Buffer.from(raw.tag, 'base64').subarray(0, 4).toString('base64')

    await expect(openBackup(JSON.stringify(raw), 'correct horse battery')).rejects.toMatchObject({ code: 'wrong-passphrase' })
  })

  // MOAVI: 보안기능 확인서 7.1.1 — 복호화 실패는 암호 연산 실패(backup_decrypt)로 감사 기록, 암호 값은 남지 않음
  it('notes a failed decryption as a crypto failure of type backup_decrypt, without the passphrase', async () => {
    ;(globalThis as any).__moaviCryptoFailures = undefined
    const seen: CryptoFailure[] = []
    setCryptoFailureSink(f => seen.push(f))
    try {
      const raw = await sealBackup(payload, 'correct horse battery', '1.4.12')
      await expect(openBackup(raw, 'wrong passphrase!')).rejects.toMatchObject({ code: 'wrong-passphrase' })
      expect(seen).toHaveLength(1)
      expect(seen[0]).toMatchObject({ action: 'crypto_failure', operation: 'backup_decrypt' })
      expect(JSON.stringify(seen[0])).not.toContain('wrong passphrase')
      // a right passphrase notes nothing
      await openBackup(raw, 'correct horse battery')
      expect(seen).toHaveLength(1)
    } finally {
      setCryptoFailureSink(null)
      ;(globalThis as any).__moaviCryptoFailures = undefined
    }
  })
})
