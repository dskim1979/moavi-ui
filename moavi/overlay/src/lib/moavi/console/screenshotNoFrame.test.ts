// MOAVI: 콘솔 미리보기 — 노드의 screendump 가 파일을 쓰지 않는 VM (GPU 패스스루 x-vga 등)
//   upstream 경로(screenshot/route.ts)는 moavi/scripts/rebrand-moavi.py 의 MOAVI-SCREENSHOT-NOFRAME 블록으로 고침
import { beforeEach, describe, expect, it, vi } from 'vitest'

const pveFetchMock = vi.fn()
const executeSSHMock = vi.fn()
const locateMock = vi.fn()

vi.mock('@/lib/vdc/guestGuard', () => ({ guardSessionGuest: async () => null }))
vi.mock('@/lib/connections/getConnection', () => ({ getConnectionById: async () => ({ id: 'c', baseUrl: 'https://pve:8006', apiToken: 't' }) }))
vi.mock('@/lib/proxmox/client', () => ({ pveFetch: (...a: unknown[]) => pveFetchMock(...a) }))
vi.mock('@/lib/proxmox/locateVm', () => ({ locateVmInCluster: (...a: unknown[]) => locateMock(...a) }))
vi.mock('@/lib/rbac', () => ({
  checkPermission: async () => null,
  buildVmResourceId: (id: string, node: string, type: string, vmid: string) => `${id}/${node}/${type}/${vmid}`,
  PERMISSIONS: { VM_CONSOLE: 'vm.console' },
}))
vi.mock('@/lib/ssh/exec', () => ({ executeSSH: (...a: unknown[]) => executeSSHMock(...a) }))
vi.mock('@/lib/ssh/node-endpoint', () => ({ resolveNodeSshEndpoint: async () => '10.0.0.1' }))

import { GET, moaviHasFramebuffer, moaviNoFrame } from '@/app/api/v1/connections/[id]/guests/[type]/[node]/[vmid]/screenshot/route'

let seq = 0
const ctx = () => ({ params: Promise.resolve({ id: `nf-${++seq}`, type: 'qemu', node: 'mkspve01', vmid: `${900 + seq}` }) })
const NO_FILE = 'base64: /tmp/pxc-screen-921.ppm: No such file or directory'

beforeEach(() => {
  pveFetchMock.mockReset()
  executeSSHMock.mockReset()
  locateMock.mockReset().mockResolvedValue(null)
})

describe('framebuffer detection', () => {
  it('treats a primary GPU passthrough (x-vga) without vga as no display', () => {
    expect(moaviHasFramebuffer({ hostpci0: '0000:01:00,pcie=1,x-vga=1' })).toBe(false)
    expect(moaviHasFramebuffer({ hostpci1: 'mapping=gpu,x-vga=on' })).toBe(false)
  })

  it('keeps the screen for normal VMs, a secondary GPU, or an explicit vga', () => {
    expect(moaviHasFramebuffer({})).toBe(true)
    expect(moaviHasFramebuffer({ hostpci0: '0000:01:00,pcie=1' })).toBe(true)
    expect(moaviHasFramebuffer({ hostpci0: '0000:01:00,x-vga=0' })).toBe(true)
    expect(moaviHasFramebuffer({ vga: 'std', hostpci0: '0000:01:00,x-vga=1' })).toBe(true)
    expect(moaviHasFramebuffer({ vga: 'serial0' })).toBe(false)
    expect(moaviHasFramebuffer(null)).toBe(true)
  })

  it('recognises the missing frame file only', () => {
    expect(moaviNoFrame(NO_FILE)).toBe(true)
    expect(moaviNoFrame('connect ECONNREFUSED 10.0.0.1:22')).toBe(false)
    expect(moaviNoFrame(undefined)).toBe(false)
  })
})

describe('GET .../screenshot when screendump writes no file', () => {
  it('answers no_display (the preview stops polling) and does not SSH again while remembered', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    pveFetchMock.mockResolvedValue({})
    executeSSHMock.mockResolvedValue({ success: false, error: NO_FILE })
    const c = ctx()

    expect(await (await GET(new Request('http://localhost'), c)).json()).toEqual({ data: null, reason: 'no_display' })
    expect(await (await GET(new Request('http://localhost'), { params: c.params })).json()).toEqual({ data: null, reason: 'no_display' })
    expect(executeSSHMock).toHaveBeenCalledTimes(1)
    expect(pveFetchMock).toHaveBeenCalledTimes(1)
    expect(warn).toHaveBeenCalledTimes(1)
    expect(error).not.toHaveBeenCalled()
    warn.mockRestore()
    error.mockRestore()
  })

  it('never runs SSH for a primary GPU passthrough VM', async () => {
    pveFetchMock.mockResolvedValue({ hostpci0: '0000:01:00,pcie=1,x-vga=1' })

    expect(await (await GET(new Request('http://localhost'), ctx())).json()).toEqual({ data: null, reason: 'no_display' })
    expect(executeSSHMock).not.toHaveBeenCalled()
  })

  it('still reports other SSH failures as ssh_failed', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    pveFetchMock.mockResolvedValue({ vga: 'std' })
    executeSSHMock.mockResolvedValue({ success: false, error: 'connect ECONNREFUSED 10.0.0.1:22' })

    expect(await (await GET(new Request('http://localhost'), ctx())).json()).toMatchObject({ data: null, reason: 'ssh_failed' })
    error.mockRestore()
  })
})
