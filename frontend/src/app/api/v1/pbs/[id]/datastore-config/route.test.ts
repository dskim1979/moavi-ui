import { beforeEach, describe, expect, it, vi } from 'vitest'

const { checkPermissionMock, accessMock, connMock, pbsFetchMock } = vi.hoisted(() => ({
  checkPermissionMock: vi.fn<(...a: any[]) => Promise<Response | null>>(),
  accessMock: vi.fn<(id: string) => Promise<any>>(),
  connMock: vi.fn<(id: string) => Promise<any>>(),
  pbsFetchMock: vi.fn<(...a: any[]) => Promise<any>>(),
}))

vi.mock('@/lib/demo/demo-api', () => ({ demoResponse: vi.fn().mockReturnValue(null) }))
vi.mock('@/lib/audit/withAudit', () => ({ withAudit: (_spec: unknown, handler: unknown) => handler }))
vi.mock('@/lib/rbac', () => ({ checkPermission: checkPermissionMock, PERMISSIONS: { CONNECTION_MANAGE: 'connection.manage' } }))
vi.mock('@/lib/vdc/scope', () => ({ assertVdcPbsAccess: accessMock }))
vi.mock('@/lib/connections/getConnection', () => ({ getPbsConnectionById: connMock, isConnectionNotFoundError: () => false }))
vi.mock('@/lib/proxmox/pbs-client', () => ({ pbsFetch: pbsFetchMock }))

import { POST } from './route'
import { GET, PUT } from './[store]/route'

const post = (body: unknown) => POST(new Request('http://x', { method: 'POST', body: JSON.stringify(body) }), { params: Promise.resolve({ id: 'p' }) })
const put = (store: string, body: unknown) => PUT(new Request('http://x', { method: 'PUT', body: JSON.stringify(body) }), { params: Promise.resolve({ id: 'p', store }) })

beforeEach(() => {
  vi.clearAllMocks()
  checkPermissionMock.mockResolvedValue(null)
  accessMock.mockResolvedValue({ kind: 'admin' })
  connMock.mockResolvedValue({ id: 'p' })
  pbsFetchMock.mockResolvedValue('UPID:pbs:1')
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('POST 데이터스토어 추가', () => {
  it('PBS 에 만들고 UPID 를 돌려줌. 기존 자료를 덮어쓰는 옵션은 보내지 않음', async () => {
    const res = await post({ name: 'main', path: '/mnt/main', comment: '주 저장소' })

    expect(res.status).toBe(200)
    expect((await res.json()).data.upid).toBe('UPID:pbs:1')
    const [, path, init] = pbsFetchMock.mock.calls[0]
    const sent = JSON.parse(init.body)

    expect(path).toBe('/config/datastore')
    expect(sent).toEqual({ name: 'main', path: '/mnt/main', 'gc-schedule': 'daily', comment: '주 저장소' })
    expect(sent['reuse-datastore']).toBeUndefined()
    expect(sent['overwrite-in-use']).toBeUndefined()
  })

  it('잘못된 입력은 PBS 로 보내지 않음', async () => {
    expect((await post({ name: 'a', path: '/mnt/a' })).status).toBe(400)
    expect((await post({ name: 'main', path: 'mnt/a' })).status).toBe(400)
    expect((await post({ name: 'main', path: '/mnt/../etc' })).status).toBe(400)
    expect((await post({ name: 'main', path: '/mnt/a', comment: 'a\nb' })).status).toBe(400)
    expect(pbsFetchMock).not.toHaveBeenCalled()
  })

  it('권한이 없거나 vDC 테넌트면 거부', async () => {
    checkPermissionMock.mockResolvedValueOnce(new Response('{}', { status: 403 }))
    expect((await post({ name: 'main', path: '/mnt/a' })).status).toBe(403)
    accessMock.mockResolvedValueOnce({ kind: 'tenant', allowed: [] })
    expect((await post({ name: 'main', path: '/mnt/a' })).status).toBe(403)
    expect(pbsFetchMock).not.toHaveBeenCalled()
  })

  it('PBS 오류를 그대로 알림', async () => {
    pbsFetchMock.mockRejectedValue(new Error("PBS 400 /config/datastore: datastore 'main' already exists."))
    const res = await post({ name: 'main', path: '/mnt/a' })

    expect(res.status).toBe(502)
    expect((await res.json()).error).toContain('already exists')
  })
})

describe('데이터스토어 수정', () => {
  it('설명 변경, 비우면 PBS 에서 항목 삭제', async () => {
    await put('main', { comment: '새 설명' })
    expect(JSON.parse(pbsFetchMock.mock.calls[0][2].body)).toEqual({ comment: '새 설명' })
    await put('main', { comment: '' })
    expect(JSON.parse(pbsFetchMock.mock.calls[1][2].body)).toEqual({ delete: ['comment'] })
  })

  it('이름 검사, 경로는 바꾸지 않음', async () => {
    expect((await put('../x', { comment: 'a' })).status).toBe(400)
    await put('main', { comment: 'a', path: '/other' })
    expect(JSON.parse(pbsFetchMock.mock.calls[0][2].body).path).toBeUndefined()
  })

  it('설정 읽기', async () => {
    pbsFetchMock.mockResolvedValue({ path: '/mnt/main', comment: 'c', 'gc-schedule': 'daily' })
    const res = await GET(new Request('http://x'), { params: Promise.resolve({ id: 'p', store: 'main' }) })

    expect((await res.json()).data).toEqual({ name: 'main', path: '/mnt/main', comment: 'c' })
  })
})
