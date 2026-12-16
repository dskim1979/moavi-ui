import { beforeEach, describe, expect, it, vi } from 'vitest'

const { pveFetch } = vi.hoisted(() => ({ pveFetch: vi.fn<(conn: any, path: string) => Promise<any>>() }))
vi.mock('@/lib/proxmox/client', () => ({ pveFetch }))

import { cicustomFor, decideInitFile, listInitFiles, parseInitFile } from './cloudInitFile'

const FILE = 'cephfs:snippets/base.yaml'

describe('cloud-init file', () => {
  it('refuses a name that could add another Proxmox option or leave the folder', () => {
    for (const bad of ['local:snippets/a.yaml,user=local:snippets/b.yaml', 'local:snippets/../x.yaml', 'local:iso/a.yaml', 'local:snippets/a.sh', 'local:snippets/a.yaml\nx', '', null, 3]) {
      expect(parseInitFile(bad), String(bad)).toBeNull()
    }
    expect(parseInitFile(FILE)).toEqual({ storage: 'cephfs', name: 'base.yaml' })
    expect(() => cicustomFor('local:snippets/a.yaml,user=x')).toThrow()
  })

  it('adds to the account and network typed in the wizard, never replaces them', () => {
    expect(cicustomFor(FILE)).toBe('vendor=cephfs:snippets/base.yaml')
  })

  it('lets a tenant use only the file of the provider blueprint it deploys', () => {
    const tenant = { requested: FILE, callerIsProvider: false }
    expect(decideInitFile({ ...tenant })).toEqual({ ok: false, reason: 'forbidden' })
    expect(decideInitFile({ ...tenant, blueprint: { providerOwned: false, cloudInit: { initFile: FILE } } })).toEqual({ ok: false, reason: 'forbidden' })
    expect(decideInitFile({ ...tenant, blueprint: { providerOwned: true, cloudInit: { initFile: 'cephfs:snippets/other.yaml' } } })).toEqual({ ok: false, reason: 'forbidden' })
    expect(decideInitFile({ ...tenant, blueprint: { providerOwned: true, cloudInit: { initFile: FILE } } })).toEqual({ ok: true, volid: FILE })
    expect(decideInitFile({ requested: FILE, callerIsProvider: true })).toEqual({ ok: true, volid: FILE })
    expect(decideInitFile({ requested: '', callerIsProvider: false })).toEqual({ ok: true, volid: null })
  })

  describe('listing', () => {
    beforeEach(() => {
      pveFetch.mockReset().mockImplementation(async (_c, path) => {
        if (path === '/nodes/n1/storage?content=snippets&enabled=1') return [{ storage: 'cephfs', shared: 1, active: 1 }, { storage: 'nfs', shared: 1, active: 1 }]
        if (path.includes('/nfs/')) throw new Error('timeout')

        return [{ volid: FILE }, { volid: 'cephfs:snippets/hook.pl' }]
      })
    })

    it('lists the YAML files, and names the storage it could not read', async () => {
      expect(await listInitFiles({}, 'n1')).toEqual({ files: [{ volid: FILE, name: 'base.yaml', storage: 'cephfs', shared: true }], unread: ['nfs'] })
    })
  })
})
