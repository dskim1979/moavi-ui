import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { demoResponse } from '../demo-api'

describe('demo GET /api/v1/rbac/permissions', () => {
  const prev = process.env.DEMO_MODE

  beforeEach(() => { process.env.DEMO_MODE = 'true' })
  afterEach(() => { process.env.DEMO_MODE = prev })

  it('groups the permissions into categories like the real route', async () => {
    const res = await demoResponse(new Request('http://localhost/api/v1/rbac/permissions'))
    const body = await (res as Response).json()

    expect(body.data.length).toBeGreaterThan(0)
    expect(body.categories.length).toBeGreaterThan(0)
    expect(body.categories.reduce((n: number, c: any) => n + c.permissions.length, 0)).toBe(body.data.length)
    expect(body.meta.total).toBe(body.data.length)
    // Real category ids, so the screen shows the translated name (rbac.categories.*)
    for (const c of body.categories) expect(['vm', 'storage', 'node', 'connection', 'backup', 'admin', 'automation', 'operations', 'sdn']).toContain(c.id)
  })
})
