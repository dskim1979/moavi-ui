import { beforeEach, describe, expect, it, vi } from 'vitest'

const { checkPermissionMock, accessMock, connMock, pbsFetchMock, findUniqueMock, captureMock } = vi.hoisted(() => ({
  checkPermissionMock: vi.fn<(...a: any[]) => Promise<Response | null>>(),
  accessMock: vi.fn<(id: string) => Promise<any>>(),
  connMock: vi.fn<(id: string) => Promise<any>>(),
  pbsFetchMock: vi.fn<(...a: any[]) => Promise<any>>(),
  findUniqueMock: vi.fn<(...a: any[]) => Promise<any>>(),
  captureMock: vi.fn<(...a: any[]) => Promise<string>>(),
}))

vi.mock('@/lib/demo/demo-api', () => ({ demoResponse: vi.fn().mockReturnValue(null) }))
vi.mock('@/lib/audit/withAudit', () => ({ withAudit: (_spec: unknown, handler: unknown) => handler }))
vi.mock('@/lib/rbac', () => ({ checkPermission: checkPermissionMock, PERMISSIONS: { CONNECTION_MANAGE: 'connection.manage', BACKUP_JOB_VIEW: 'backup.job.view' } }))
vi.mock('@/lib/vdc/scope', () => ({ assertVdcPbsAccess: accessMock }))
vi.mock('@/lib/connections/getConnection', () => ({ getPbsConnectionById: connMock, isConnectionNotFoundError: (e: any) => /not found/i.test(e?.message || '') }))
vi.mock('@/lib/proxmox/pbs-client', () => ({ pbsFetch: pbsFetchMock }))
vi.mock('@/lib/proxmox/pbsFingerprint', () => ({ captureFingerprint: captureMock }))
vi.mock('@/lib/db/prisma', () => ({ prisma: { connection: { findUnique: findUniqueMock } } }))

import { GET, POST } from './route'

const SECRET = 'stored-secret-value'
const TARGET = { id: 'tgt', name: 'target', baseUrl: 'https://tgt:8007', apiToken: 'a@pbs!t:x', insecureDev: false }
const SOURCE = { id: 'src', name: 'source', baseUrl: 'https://src.local:8007', apiToken: `moavi@pbs!mgmt:${SECRET}`, insecureDev: false }

const post = (body: unknown) => POST(new Request('http://x/api', { method: 'POST', body: JSON.stringify(body) }), { params: Promise.resolve({ id: 'tgt' }) })
const calls = (method: string) => pbsFetchMock.mock.calls.filter(c => c[2]?.method === method)
const sent = (call: any[]) => JSON.parse(call[2].body)

let remotes: any[]

beforeEach(() => {
  vi.clearAllMocks()
  remotes = []
  checkPermissionMock.mockResolvedValue(null)
  accessMock.mockResolvedValue({ kind: 'admin' })
  connMock.mockImplementation(async id => (id === 'tgt' ? TARGET : SOURCE))
  findUniqueMock.mockResolvedValue({ fingerprint: 'AA:BB' })
  pbsFetchMock.mockImplementation(async (_c, path, init) => {
    if (path === '/config/remote' && !init?.method) return remotes
    if (path.endsWith('/scan')) return [{ store: 'main' }, { store: 'weekly' }]

    return null
  })
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('POST 원격 연결', () => {
  it('저장된 토큰을 나눠 원격을 만들고 데이터스토어 목록을 돌려줌. 비밀값은 응답에 없음', async () => {
    const res = await post({ sourceId: 'src' })
    const text = await res.text()
    const body = JSON.parse(text)

    expect(res.status).toBe(200)
    expect(body.data.datastores).toEqual(['main', 'weekly'])
    expect(body.data.reused).toBe(false)
    expect(text).not.toContain(SECRET)
    const payload = sent(calls('POST')[0])

    expect(payload).toMatchObject({ host: 'src.local', port: 8007, 'auth-id': 'moavi@pbs!mgmt', password: SECRET })
    expect(payload.name).toMatch(/^moavi-[0-9a-f]{12}$/)
  })

  it('공인 인증서면 지문을 고정하지 않음', async () => {
    await post({ sourceId: 'src' })
    expect(sent(calls('POST')[0]).fingerprint).toBeUndefined()
    expect(findUniqueMock).not.toHaveBeenCalled()
  })

  it('사설 인증서면 설정에 저장된 지문을 씀', async () => {
    connMock.mockImplementation(async id => (id === 'tgt' ? TARGET : { ...SOURCE, insecureDev: true }))
    await post({ sourceId: 'src' })
    expect(sent(calls('POST')[0]).fingerprint).toBe('AA:BB')
    expect(captureMock).not.toHaveBeenCalled()
  })

  it('저장된 지문이 없으면 그때 읽음', async () => {
    connMock.mockImplementation(async id => (id === 'tgt' ? TARGET : { ...SOURCE, insecureDev: true }))
    findUniqueMock.mockResolvedValue({ fingerprint: null })
    captureMock.mockResolvedValue('CC:DD')
    await post({ sourceId: 'src' })
    expect(sent(calls('POST')[0]).fingerprint).toBe('CC:DD')
  })

  it('복제 전용 토큰을 주면 그것을 씀', async () => {
    await post({ sourceId: 'src', authId: 'sync@pbs!repl', secret: 'dedicated' })
    expect(sent(calls('POST')[0])).toMatchObject({ 'auth-id': 'sync@pbs!repl', password: 'dedicated' })
  })

  it('같은 서버를 가리키는 다른 원격이 있으면 고치지 않고 재사용', async () => {
    remotes = [{ name: 'pbs-master', host: 'src.local', port: 8007 }]
    const body = await (await post({ sourceId: 'src' })).json()

    expect(body.data).toMatchObject({ remote: 'pbs-master', reused: true })
    expect(calls('POST')).toHaveLength(0)
    expect(calls('PUT')).toHaveLength(0)
  })

  it('다른 원격이 있는데 전용 토큰을 주면 409 (덮어쓰지 않음)', async () => {
    remotes = [{ name: 'pbs-master', host: 'src.local', port: 8007 }]
    const res = await post({ sourceId: 'src', authId: 'sync@pbs!repl', secret: 'dedicated' })

    expect(res.status).toBe(409)
    expect((await res.json()).code).toBe('remote-exists')
    expect(calls('PUT')).toHaveLength(0)
  })

  it('MOAVI 가 만든 원격: 주소는 갱신, 전용 토큰이 없으면 토큰은 그대로', async () => {
    await post({ sourceId: 'src' })
    const name = sent(calls('POST')[0]).name

    pbsFetchMock.mockClear()
    remotes = [{ name, host: 'old.local', port: 8007 }]
    await post({ sourceId: 'src' })
    const payload = sent(calls('PUT')[0])

    expect(payload).toMatchObject({ host: 'src.local', port: 8007 })
    expect(payload.password).toBeUndefined()
    expect(payload['auth-id']).toBeUndefined()
  })

  it('접속 확인에 실패하면 방금 만든 원격을 지움', async () => {
    pbsFetchMock.mockImplementation(async (_c, path, init) => {
      if (path === '/config/remote' && !init?.method) return []
      if (path.endsWith('/scan')) throw new Error(`PBS 400 scan: bad ${SECRET}`)

      return null
    })
    const res = await post({ sourceId: 'src' })
    const text = await res.text()

    expect(res.status).toBe(502)
    expect(JSON.parse(text)).toMatchObject({ code: 'scan-failed', rolledBack: true })
    expect(text).not.toContain(SECRET)
    expect(calls('DELETE')).toHaveLength(1)
  })

  it('이미 있던 원격은 접속 확인이 실패해도 지우지 않음', async () => {
    remotes = [{ name: 'pbs-master', host: 'src.local', port: 8007 }]
    pbsFetchMock.mockImplementation(async (_c, path, init) => {
      if (path === '/config/remote' && !init?.method) return remotes
      if (path.endsWith('/scan')) throw new Error('PBS 500 scan')

      return null
    })
    const body = await (await post({ sourceId: 'src' })).json()

    expect(body.rolledBack).toBe(false)
    expect(calls('DELETE')).toHaveLength(0)
  })

  it('PBS 403 은 권한 오류로 구분', async () => {
    pbsFetchMock.mockImplementation(async (_c, path, init) => {
      if (path === '/config/remote' && !init?.method) return []
      if (init?.method === 'POST') throw new Error('PBS 403 /config/remote: permission check failed')

      return null
    })
    expect((await (await post({ sourceId: 'src' })).json()).code).toBe('pbs-permission')
  })
})

describe('POST 거부', () => {
  it('서버 연결 관리 권한이 없으면 PBS 를 건드리지 않음', async () => {
    checkPermissionMock.mockResolvedValue(new Response('{}', { status: 403 }))
    expect((await post({ sourceId: 'src' })).status).toBe(403)
    expect(checkPermissionMock).toHaveBeenCalledWith('connection.manage')
    expect(connMock).not.toHaveBeenCalled()
    expect(pbsFetchMock).not.toHaveBeenCalled()
  })

  it('원본 서버에 접근할 수 없는 vDC 테넌트는 거부', async () => {
    accessMock.mockImplementation(async id => (id === 'src' ? { kind: 'tenant', allowed: [] } : { kind: 'admin' }))
    expect((await post({ sourceId: 'src' })).status).toBe(403)
    expect(pbsFetchMock).not.toHaveBeenCalled()
  })

  it('자기 자신으로는 연결 안 됨', async () => {
    expect((await post({ sourceId: 'tgt' })).status).toBe(400)
  })

  it('토큰 ID 만 주거나 형식이 틀리면 거부 (저장된 토큰으로 대신하지 않음)', async () => {
    expect((await post({ sourceId: 'src', authId: 'sync@pbs!repl' })).status).toBe(400)
    expect((await post({ sourceId: 'src', authId: 'nope', secret: 'x' })).status).toBe(400)
    expect(pbsFetchMock).not.toHaveBeenCalled()
  })

  it('저장된 값이 API 토큰이 아니면 거부', async () => {
    connMock.mockImplementation(async id => (id === 'tgt' ? TARGET : { ...SOURCE, apiToken: 'root@pam:pw' }))
    const res = await post({ sourceId: 'src' })

    expect(res.status).toBe(400)
    expect((await res.json()).code).toBe('bad-token')
  })

  it('경로가 붙은 주소는 원격으로 쓸 수 없음', async () => {
    connMock.mockImplementation(async id => (id === 'tgt' ? TARGET : { ...SOURCE, baseUrl: 'https://proxy/pbs' }))
    expect((await (await post({ sourceId: 'src' })).json()).code).toBe('bad-address')
  })

  it('없는 서버는 404', async () => {
    connMock.mockRejectedValue(new Error('PBS Connection not found: src'))
    expect((await post({ sourceId: 'src' })).status).toBe(404)
  })
})

describe('GET 원격 데이터스토어', () => {
  const get = (q: string) => GET(new Request(`http://x/api?${q}`), { params: Promise.resolve({ id: 'tgt' }) })

  it('원격 이름을 검사하고 목록을 돌려줌', async () => {
    expect((await get('remote=../x')).status).toBe(400)
    expect((await (await get('remote=pbs-master')).json()).data.datastores).toEqual(['main', 'weekly'])
  })
})
