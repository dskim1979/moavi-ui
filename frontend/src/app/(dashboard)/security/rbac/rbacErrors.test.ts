import { describe, expect, it } from 'vitest'

import { readFailure, revokeErrorText, roleDeleteErrorText, roleSaveErrorText } from './rbacErrors'

const t = (key: string, values?: Record<string, unknown>) => key + (values ? ` ${JSON.stringify(values)}` : '')

describe('rbac error texts', () => {
  it('names the user count when a role is still assigned', () => {
    expect(roleDeleteErrorText(400, { error: 'This role is assigned to 3 user(s). Remove the assignments first.' }, t))
      .toBe('rbacPage.errors.roleInUse {"count":3}')
    expect(roleDeleteErrorText(400, { error: 'Cannot delete a system role' }, t)).toBe('rbacPage.errors.systemRole')
    expect(roleDeleteErrorText(404, { error: 'Role not found' }, t)).toBe('rbacPage.errors.roleNotFound')
    expect(roleDeleteErrorText(500, { error: 'boom' }, t)).toBe('rbacPage.errors.other {"detail":"boom"}')
  })

  it('translates a duplicate role name', () => {
    expect(roleSaveErrorText({ error: 'A role with this name already exists', code: 'ROLE_NAME_TAKEN' }, t)).toBe('rbacPage.errors.roleNameTaken')
    expect(roleSaveErrorText({ error: 'Unknown tenant: x' }, t)).toBe('Unknown tenant: x')
  })

  it('maps the revoke refusals', () => {
    expect(revokeErrorText(400, { error: 'You cannot revoke your own roles' }, t)).toBe('rbacPage.errors.ownRoles')
    expect(revokeErrorText(400, { error: 'An API token cannot revoke the roles of its creator' }, t)).toBe('rbacPage.errors.ownRoles')
    expect(revokeErrorText(409, { error: 'managed', code: 'SERVICE_DESK_MANAGED' }, t)).toBe('rbacPage.errors.serviceDeskManaged')
    expect(revokeErrorText(404, { error: 'Assignment not found' }, t)).toBe('rbacPage.errors.assignmentNotFound')
  })

  it('reads a failure only from a refused response', async () => {
    expect(await readFailure(new Response('{}', { status: 200 }), revokeErrorText, t)).toBeNull()
    expect(await readFailure(new Response('not json', { status: 404 }), revokeErrorText, t)).toBe('rbacPage.errors.assignmentNotFound')
  })
})
