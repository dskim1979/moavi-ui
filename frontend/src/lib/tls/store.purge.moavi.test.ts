// MOAVI: 교체된 HTTPS 인증서 키 정리 (국가용 8.4.1) — store.ts 의 purgeReplacedCertificates (rebrand MOAVI-NATIONAL-4)
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { prismaMock } = vi.hoisted(() => {
  const prismaMock: any = {
    tlsCertificate: {
      findUnique: vi.fn(),
      findMany: vi.fn(),
      updateMany: vi.fn(),
      update: vi.fn(),
      deleteMany: vi.fn(),
    },
  }

  prismaMock.$transaction = vi.fn(async (fn: any) => fn(prismaMock))

  return { prismaMock }
})

vi.mock('@/lib/db/prisma', () => ({ prisma: prismaMock }))

import { activateCertificate } from '@/lib/tls/store'

const row = (id: string, data: any = {}) => ({
  id, source: 'uploaded', commonName: 'x', sanNames: [], issuer: 'x', serial: '1', fingerprint: 'AA',
  notBefore: new Date(), notAfter: new Date(Date.now() + 86400_000), createdAt: new Date(), isActive: false, ...data,
})

beforeEach(() => vi.clearAllMocks())

describe('교체된 인증서 정리', () => {
  it('되돌리기용 직전 1개만 남기고, 그보다 오래된 것과 만료된 것은 키를 덮어쓴 뒤 지움', async () => {
    const day = 86400_000

    prismaMock.tlsCertificate.findUnique.mockResolvedValue(row('new'))
    prismaMock.tlsCertificate.update.mockImplementation(async ({ where, data }: any) => row(where.id, data))
    prismaMock.tlsCertificate.findMany.mockResolvedValue([
      { id: 'prev', notAfter: new Date(Date.now() + day) },
      { id: 'older', notAfter: new Date(Date.now() + day) },
      { id: 'expired', notAfter: new Date(Date.now() - day) },
    ])

    await activateCertificate('new')
    const wiped = prismaMock.tlsCertificate.update.mock.calls.filter((c: any) => 'keyEncrypted' in c[0].data).map((c: any) => c[0].where.id)

    expect(wiped).toEqual(['older', 'expired'])
    expect(prismaMock.tlsCertificate.deleteMany).toHaveBeenCalledWith({ where: { id: { in: ['older', 'expired'] } } })
  })

  it('직전 것이 만료됐으면 그것도 지움, 지울 것이 없으면 아무것도 안 함', async () => {
    prismaMock.tlsCertificate.findUnique.mockResolvedValue(row('new'))
    prismaMock.tlsCertificate.update.mockImplementation(async ({ where, data }: any) => row(where.id, data))
    prismaMock.tlsCertificate.findMany.mockResolvedValue([])
    await activateCertificate('new')
    expect(prismaMock.tlsCertificate.deleteMany).not.toHaveBeenCalled()

    prismaMock.tlsCertificate.findMany.mockResolvedValue([{ id: 'prev', notAfter: new Date(Date.now() - 1000) }])
    await activateCertificate('new')
    expect(prismaMock.tlsCertificate.deleteMany).toHaveBeenCalledWith({ where: { id: { in: ['prev'] } } })
  })
})
