'use client'

// MOAVI: 연결 편집 > SSH 탭 > SSH 연결 테스트 결과 아래 — 예전 버전에서 '자동으로 고정된' SSH 호스트 키를 관리자가 확인
//   기반 v1.5.1 부터 방화벽 로그 전달(포워더) 설치 등은 관리자가 확인한 키만 받음. 원본의 확인 화면(설정 > SSH 명령 >
//   SSH 호스트 키)은 MOAVI 가 SSH 명령 탭을 숨겨 쓸 수 없으므로, 이 연결의 노드 키만 여기서 확인
//   (API 는 원본 /api/v1/ssh/host-keys · /confirm 그대로 — 권한·감사 로그도 원본대로)
//   키가 바뀌었거나 처음 보는 노드는 원본이 테스트 결과 줄에 [이 키 신뢰] 를 이미 보여 줌 → 여기서는 '자동 고정'만

import { useEffect, useState } from 'react'
import { useLocale } from 'next-intl'
import { Box, Button, CircularProgress, Typography } from '@mui/material'

type TestNode = { node?: string; status?: string; host?: string; ip?: string; port?: number }
type HostKeyRow = { host: string; keyType: string; fingerprint: string | null; origin: string; legacy?: boolean }
type Row = HostKeyRow & { node: string; fingerprint: string }

const endpointOf = (n: TestNode, defaultPort = 22) => {
  const h = String(n.host || n.ip || '').trim().toLowerCase().replace(/^\[(.*)\]$/, '$1')

  return h ? `${h}:${n.port && n.port > 0 ? n.port : defaultPort}` : ''
}

export default function MoaviHostKeyConfirm({ nodes, defaultPort = 22 }: { nodes: TestNode[]; defaultPort?: number }) {
  const ko = useLocale() === 'ko'
  const [rows, setRows] = useState<Row[]>([])
  const [ask, setAsk] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [done, setDone] = useState<string[]>([])

  useEffect(() => {
    let alive = true
    const byEndpoint = new Map<string, string>()

    for (const n of nodes || []) {
      const ep = endpointOf(n, defaultPort)

      if (n.status === 'ok' && ep) byEndpoint.set(ep, n.node || ep)
    }

    if (byEndpoint.size === 0) {
      setRows([])

      return
    }

    fetch('/api/v1/ssh/host-keys')
      .then(r => (r.ok ? r.json() : null))
      .then(json => {
        if (!alive) return
        const keys: HostKeyRow[] = Array.isArray(json?.keys) ? json.keys : []

        setRows(keys
          .filter(k => k.origin === 'automatic' && !k.legacy && !!k.fingerprint && byEndpoint.has(String(k.host).toLowerCase()))
          .map(k => ({ ...k, fingerprint: k.fingerprint as string, node: byEndpoint.get(String(k.host).toLowerCase()) as string })))
      })
      .catch(() => alive && setRows([]))

    return () => {
      alive = false
    }
  }, [nodes, defaultPort])

  const trust = async (r: Row) => {
    const id = `${r.host} ${r.keyType}`

    setBusy(id)
    setErrors(e => ({ ...e, [id]: '' }))
    try {
      const res = await fetch('/api/v1/ssh/host-keys/confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ host: r.host, fingerprint: r.fingerprint })
      })
      const json = await res.json().catch(() => ({}))

      if (res.ok) setDone(d => [...d, id])
      else setErrors(e => ({ ...e, [id]: json?.error || `HTTP ${res.status}` }))
    } catch (err: any) {
      setErrors(e => ({ ...e, [id]: err?.message || String(err) }))
    } finally {
      setBusy(null)
      setAsk(null)
    }
  }

  const left = rows.filter(r => !done.includes(`${r.host} ${r.keyType}`))

  if (rows.length === 0) return null

  return (
    <Box sx={{ mt: 1.5, pt: 1.5, borderTop: '1px dashed', borderColor: 'divider' }}>
      <Typography variant='body2' sx={{ fontWeight: 600 }}>
        {ko ? 'SSH 호스트 키 확인' : 'SSH host key confirmation'}
      </Typography>
      <Typography variant='caption' color='text.secondary' sx={{ display: 'block', mb: 1 }}>
        {left.length === 0
          ? (ko ? '이 연결의 노드 키를 모두 확인했습니다.' : 'Every node key of this connection is confirmed.')
          : (ko
            ? '아래 키는 예전 버전에서 자동으로 고정된 키입니다. SSH 기능은 그대로 동작하지만, 방화벽 로그 전달 모드처럼 관리자가 확인한 키만 쓰는 기능이 있습니다. 각 노드에서 ssh-keygen -lf /etc/ssh/ssh_host_*_key.pub 로 본 지문과 같을 때만 신뢰하세요.'
            : 'These keys were pinned automatically by an earlier version. SSH keeps working, but some features, such as the firewall log forwarder, only use keys an administrator confirmed. Trust a key only when it matches what the node reports (ssh-keygen -lf /etc/ssh/ssh_host_*_key.pub).')}
      </Typography>
      {rows.map(r => {
        const id = `${r.host} ${r.keyType}`
        const ok = done.includes(id)

        return (
          <Box key={id} sx={{ ml: 1, mb: 0.75 }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
              <i className={ok ? 'ri-shield-check-line' : 'ri-key-2-line'} style={{ color: ok ? '#22c55e' : '#f59e0b' }} />
              <Typography variant='body2'>{r.node} ({r.host})</Typography>
              <Typography variant='caption' color='text.secondary' sx={{ fontFamily: 'monospace', wordBreak: 'break-all' }}>
                {r.keyType} {r.fingerprint}
              </Typography>
              {ok ? (
                <Typography variant='caption' color='success.main'>{ko ? '확인됨' : 'Confirmed'}</Typography>
              ) : ask === id ? (
                <>
                  <Typography variant='caption' color='warning.main'>
                    {ko ? '노드에서 본 지문과 같습니까?' : 'Does it match the node?'}
                  </Typography>
                  <Button size='small' variant='contained' color='warning' disabled={busy !== null} onClick={() => trust(r)}
                    startIcon={busy === id ? <CircularProgress size={12} color='inherit' /> : undefined}>
                    {ko ? '같음, 신뢰' : 'Yes, trust'}
                  </Button>
                  <Button size='small' disabled={busy !== null} onClick={() => setAsk(null)}>{ko ? '취소' : 'Cancel'}</Button>
                </>
              ) : (
                <Button size='small' variant='outlined' disabled={busy !== null} onClick={() => setAsk(id)}>
                  {ko ? '이 키 신뢰' : 'Trust this key'}
                </Button>
              )}
            </Box>
            {errors[id] && (
              <Typography variant='caption' color='error' sx={{ display: 'block', ml: 3 }}>
                {ko ? '신뢰하지 못했습니다: ' : 'Could not trust: '}{errors[id]}
              </Typography>
            )}
          </Box>
        )
      })}
    </Box>
  )
}
