/**
 * Dashboard rename / duplicate / delete: a rename only removes the original
 * once the new name was really created (TTA: renaming to a taken name or past
 * the 20-dashboard limit used to delete the original).
 */
import { describe, expect, it, vi } from 'vitest'

import { copyDashboardName, dashboardNameError, deleteDashboard, duplicateDashboard, renameDashboard } from './dashboardManage'

const json = (status, body) => new Response(JSON.stringify(body), { status })
const WIDGETS = [{ id: 'w1', type: 'kpiVms', x: 0, y: 0, w: 3, h: 2 }]

// A fetch that answers per method; records every call.
function server({ get = json(200, { data: { name: 'Ops', widgets: WIDGETS } }), post = json(200, { data: {} }), del = json(200, { success: true }) } = {}) {
  return vi.fn(async (url, init) => {
    const method = init?.method || 'GET'

    if (method === 'GET') return get
    if (method === 'POST') return post

    return del
  })
}

const methods = fetchFn => fetchFn.mock.calls.map(([, init]) => init?.method || 'GET')

describe('dashboardNameError', () => {
  it('refuses an empty name and a name already taken', () => {
    expect(dashboardNameError('  ', { takenNames: ['Ops'] })).toBe('nameRequired')
    expect(dashboardNameError('Ops', { takenNames: ['Ops'] })).toBe('nameTaken')
    expect(dashboardNameError('Default', { takenNames: [] })).toBe('nameTaken')
    expect(dashboardNameError('Night', { takenNames: ['Ops'] })).toBeNull()
  })

  it('lets a rename keep its own name', () => {
    expect(dashboardNameError('Ops', { takenNames: ['Ops'], oldName: 'Ops' })).toBeNull()
  })
})

describe('copyDashboardName', () => {
  it('adds the localized suffix and counts past a taken copy', () => {
    expect(copyDashboardName('Ops', ['Ops'], '사본')).toBe('Ops (사본)')
    expect(copyDashboardName('Ops', ['Ops', 'Ops (사본)'], '사본')).toBe('Ops (사본 2)')
  })
})

describe('renameDashboard', () => {
  it('creates the new name, then deletes the old one', async () => {
    const fetchFn = server()

    expect(await renameDashboard(fetchFn, 'Ops', 'Night')).toEqual({ ok: true })
    expect(methods(fetchFn)).toEqual(['GET', 'POST', 'DELETE'])
    expect(JSON.parse(fetchFn.mock.calls[1][1].body)).toEqual({ name: 'Night', widgets: WIDGETS })
  })

  it('keeps the original when the name is taken (409)', async () => {
    const fetchFn = server({ post: json(409, { error: 'A dashboard with this name already exists' }) })

    expect(await renameDashboard(fetchFn, 'Ops', 'Taken')).toMatchObject({ ok: false, key: 'nameTaken' })
    expect(methods(fetchFn)).not.toContain('DELETE')
  })

  it('keeps the original at the dashboard limit (400)', async () => {
    const fetchFn = server({ post: json(400, { error: 'Maximum 20 dashboards reached' }) })

    expect(await renameDashboard(fetchFn, 'Ops', 'Night')).toMatchObject({ ok: false, key: 'maxDashboards' })
    expect(methods(fetchFn)).not.toContain('DELETE')
  })

  it('never renames Default (it cannot be deleted, so a copy would be left)', async () => {
    const fetchFn = server()

    expect(await renameDashboard(fetchFn, 'Default', 'Main')).toMatchObject({ ok: false, key: 'defaultLocked' })
    expect(fetchFn).not.toHaveBeenCalled()
  })

  it('says both remain when the old one could not be deleted', async () => {
    const fetchFn = server({ del: json(500, { error: 'db down' }) })

    expect(await renameDashboard(fetchFn, 'Ops', 'Night')).toMatchObject({ ok: false, key: 'renameOldKept', partial: true })
  })
})

describe('duplicateDashboard', () => {
  it('reports a refused copy instead of success', async () => {
    const fetchFn = server({ post: json(400, { error: 'Maximum 20 dashboards reached' }) })

    expect(await duplicateDashboard(fetchFn, 'Ops', 'Ops (사본)', () => 'new')).toMatchObject({ ok: false, key: 'maxDashboards' })
  })

  it('gives the copied widgets new ids', async () => {
    const fetchFn = server()

    expect(await duplicateDashboard(fetchFn, 'Ops', 'Ops (사본)', () => 'new')).toEqual({ ok: true })
    expect(JSON.parse(fetchFn.mock.calls[1][1].body).widgets[0].id).toBe('new')
  })
})

describe('deleteDashboard', () => {
  it('checks the answer', async () => {
    expect(await deleteDashboard(server({ del: json(404, { error: 'Dashboard not found' }) }), 'Gone')).toMatchObject({ ok: false, key: 'notFound' })
    expect(await deleteDashboard(server({ del: json(500, { error: 'boom' }) }), 'Ops')).toMatchObject({ ok: false, key: 'writeFailed', detail: 'boom' })
    expect(await deleteDashboard(server(), 'Ops')).toEqual({ ok: true })
  })
})
