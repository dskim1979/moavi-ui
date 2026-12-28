// MOAVI: 초대 · 비밀번호 재설정 링크 (TTA-26-03298 3차 결함 2 · 11)
import { createHash } from 'node:crypto'

import { beforeEach, describe, expect, it, vi } from 'vitest'

const store = vi.hoisted(() => new Map<string, any>())
const mail = vi.hoisted(() => ({ settings: { available: true, enabled: true, alertsEnabled: true, recipients: [], smtp: { host: 'mail.example.com' } as any } as any }))

vi.mock('@/lib/db/prisma', () => {
  const k = (w: any) => `${w.key_tenantId.key}|${w.key_tenantId.tenantId}`
  return {
    prisma: {
      setting: {
        upsert: vi.fn(async ({ where, create, update }: any) => { const key = k(where); store.set(key, { ...(store.get(key) ?? create), ...update, key: create.key, tenantId: create.tenantId }); return store.get(key) }),
        findFirst: vi.fn(async ({ where }: any) => [...store.values()].find(r => r.tenantId === where.tenantId && r.key.startsWith(where.key.startsWith) && r.value?.[where.value.path[0]] === where.value.equals) ?? null),
        findMany: vi.fn(async ({ where }: any) => [...store.values()].filter(r => r.tenantId === where.tenantId && where.key.in.includes(r.key))),
        deleteMany: vi.fn(async ({ where }: any) => {
          let count = 0
          for (const [key, r] of store) {
            if (r.tenantId !== where.tenantId) continue
            if (typeof where.key === 'string' ? r.key === where.key : where.key.in.includes(r.key)) { store.delete(key); count++ }
          }
          return { count }
        }),
      },
    },
  }
})
vi.mock('@/lib/moavi/mail/smtp', () => ({ readMailSettings: vi.fn(async () => mail.settings) }))

import {
  buildLinkMail, consumeEmailLink, createEmailLink, deleteEmailLinks, isInvitableEmail, linkBaseUrl, lookupEmailLink, mailReadiness, pendingInvites, splitInviteEmails,
} from './emailLinks'

beforeEach(() => {
  store.clear()
  mail.settings = { available: true, enabled: true, alertsEnabled: true, recipients: [], smtp: { host: 'mail.example.com' } }
})

describe('splitInviteEmails', () => {
  it('splits on commas, semicolons and new lines, lower-cases and drops repeats', () => {
    expect(splitInviteEmails('Kim@Example.com, lee@example.com;park@example.com\nkim@example.com ,, ')).toEqual(['kim@example.com', 'lee@example.com', 'park@example.com'])
    expect(splitInviteEmails(['a@x.kr', 'b@x.kr, c@x.kr'])).toEqual(['a@x.kr', 'b@x.kr', 'c@x.kr'])
  })
  it('rejects addresses that are not one plain address', () => {
    expect(isInvitableEmail('kim@example.com')).toBe(true)
    for (const bad of ['kim', 'kim@', 'kim@example', '<kim@example.com>', 'a b@example.com']) expect(isInvitableEmail(bad)).toBe(false)
  })
})

describe('mailReadiness', () => {
  it('is ready only with email on and an SMTP server', async () => {
    expect(await mailReadiness()).toEqual({ ready: true })
    mail.settings.enabled = false
    expect(await mailReadiness()).toEqual({ ready: false, reason: 'disabled' })
    mail.settings.enabled = true
    mail.settings.smtp = null
    expect(await mailReadiness()).toEqual({ ready: false, reason: 'no_smtp' })
    mail.settings.available = false
    expect(await mailReadiness()).toEqual({ ready: false, reason: 'engine' })
  })
})

describe('links', () => {
  it('stores only the hash, finds the link by its value and lets it be used once', async () => {
    const { token } = await createEmailLink({ kind: 'invite', userId: 'u1', email: 'kim@example.com', createdBy: 'admin' })
    const raw = JSON.stringify([...store.values()])
    expect(raw).not.toContain(token)
    expect(raw).toContain(createHash('sha256').update(token).digest('hex'))

    const found = await lookupEmailLink(token)
    expect(found).toMatchObject({ ok: true, kind: 'invite', userId: 'u1', email: 'kim@example.com' })
    if (!found.ok) throw new Error('not found')
    expect(await consumeEmailLink(found.key)).toBe(true)
    expect(await consumeEmailLink(found.key)).toBe(false)
    expect(await lookupEmailLink(token)).toEqual({ ok: false, reason: 'invalid' })
  })

  it('a new link of the same kind replaces the earlier one', async () => {
    const first = await createEmailLink({ kind: 'reset', userId: 'u1', email: 'kim@example.com' })
    const second = await createEmailLink({ kind: 'reset', userId: 'u1', email: 'kim@example.com' })
    expect(await lookupEmailLink(first.token)).toEqual({ ok: false, reason: 'invalid' })
    expect(await lookupEmailLink(second.token)).toMatchObject({ ok: true, kind: 'reset' })
  })

  it('expires: invitation after 72 h, reset after 1 h', async () => {
    const now = new Date('2026-12-28T00:00:00Z')
    const inv = await createEmailLink({ kind: 'invite', userId: 'u1', email: 'a@x.kr', now })
    const rst = await createEmailLink({ kind: 'reset', userId: 'u2', email: 'b@x.kr', now })
    expect((await lookupEmailLink(inv.token, new Date(now.getTime() + 71 * 3600_000))).ok).toBe(true)
    expect(await lookupEmailLink(inv.token, new Date(now.getTime() + 72 * 3600_000))).toEqual({ ok: false, reason: 'expired' })
    expect((await lookupEmailLink(rst.token, new Date(now.getTime() + 59 * 60_000))).ok).toBe(true)
    expect(await lookupEmailLink(rst.token, new Date(now.getTime() + 60 * 60_000))).toEqual({ ok: false, reason: 'expired' })
  })

  it('refuses garbage without a lookup hit', async () => {
    for (const t of [undefined, '', 'short', 'x'.repeat(500), 123]) expect(await lookupEmailLink(t)).toEqual({ ok: false, reason: 'invalid' })
  })

  it('lists pending invitations and deletes links of a user', async () => {
    await createEmailLink({ kind: 'invite', userId: 'u1', email: 'a@x.kr' })
    await createEmailLink({ kind: 'reset', userId: 'u1', email: 'a@x.kr' })
    expect([...(await pendingInvites(['u1', 'u2'])).keys()]).toEqual(['u1'])
    await deleteEmailLinks('u1')
    expect(store.size).toBe(0)
  })
})

describe('mail text', () => {
  it('escapes the address in the HTML and carries the link', () => {
    const m = buildLinkMail({ kind: 'invite', url: 'https://moavi.local/invite/abc', email: '"><b>x@y.kr', inviter: 'Admin', expiresAt: new Date(), en: false })
    expect(m.subject).toContain('초대')
    expect(m.text).toContain('https://moavi.local/invite/abc')
    expect(m.html).not.toContain('"><b>')
  })
  it('builds the link from the address the admin opened', () => {
    expect(linkBaseUrl(new Request('http://x/api', { headers: { origin: 'https://192.168.0.153' } }))).toBe('https://192.168.0.153')
    expect(linkBaseUrl(new Request('http://x/api', { headers: { host: 'moavi.example.kr', 'x-forwarded-proto': 'https' } }))).toBe('https://moavi.example.kr')
  })
})
