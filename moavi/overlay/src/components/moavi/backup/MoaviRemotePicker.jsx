'use client'

// MOAVI 백업 콘솔 — 복제 작업의 원본 서버 고르기
//  이 PBS 에 이미 있는 원격과, 설정에 등록됐지만 아직 연결 안 된 PBS 를 함께 보여 줌.
//  서버 등록은 설정 화면에서만 하고, 여기서는 PBS 끼리의 연결(원격)만 만듦
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/backup/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useEffect, useMemo, useState } from 'react'

import { Alert, Box, Button, Checkbox, FormControl, FormControlLabel, FormHelperText, InputLabel, ListSubheader, MenuItem, Select, TextField } from '@mui/material'

import { findRemoteFor, pbsEndpoint } from '@/lib/moavi/pbsAdmin'

import { useBackupText } from './text'

export default function MoaviRemotePicker({ pbsId, pbsConnections = [], canLink = false, remote, remoteStore, onChange }) {
  const tx = useBackupText()
  const base = `/api/v1/pbs/${encodeURIComponent(pbsId)}`
  const [remotes, setRemotes] = useState([])
  const [linkConn, setLinkConn] = useState(null)
  const [useToken, setUseToken] = useState(false)
  const [authId, setAuthId] = useState('')
  const [secret, setSecret] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [done, setDone] = useState(null)
  const [stores, setStores] = useState([])

  const targetName = pbsConnections.find(c => c.id === pbsId)?.name || pbsId

  useEffect(() => {
    let stop = false

    fetch(`${base}/remotes`, { cache: 'no-store' })
      .then(r => r.json())
      .then(json => { if (!stop && Array.isArray(json?.data)) setRemotes(json.data) })
      .catch(() => {})

    return () => { stop = true }
  }, [base])

  // 원격의 데이터스토어 목록. 읽지 못하면 직접 입력
  useEffect(() => {
    if (!remote) { setStores([]); return }
    let stop = false

    fetch(`${base}/remote-link?remote=${encodeURIComponent(remote)}`, { cache: 'no-store' })
      .then(r => r.json())
      .then(json => { if (!stop) setStores(Array.isArray(json?.data?.datastores) ? json.data.datastores : []) })
      .catch(() => { if (!stop) setStores([]) })

    return () => { stop = true }
  }, [base, remote])

  const unlinked = useMemo(() => pbsConnections.filter(conn => {
    if (conn.id === pbsId) return false
    const endpoint = pbsEndpoint(conn.baseUrl)

    return !endpoint || !findRemoteFor(remotes, endpoint)
  }), [pbsConnections, pbsId, remotes])

  const known = remotes.some(r => r.name === remote)
  let value = ''

  if (linkConn) value = `conn:${linkConn.id}`
  else if (remote) value = `remote:${remote}`

  const pick = next => {
    setError(null)
    setDone(null)
    if (next.startsWith('conn:')) {
      setLinkConn(pbsConnections.find(c => c.id === next.slice(5)) || null)
      onChange({ remote: '', remoteStore: '' })
    } else {
      setLinkConn(null)
      onChange({ remote: next.slice(7), remoteStore: '' })
    }
  }

  const describe = json => {
    const name = linkConn?.name || linkConn?.id || ''
    const detail = json?.error || ''

    switch (json?.code) {
      case 'pbs-permission': return tx('rmErrPermission', { target: targetName })
      case 'scan-failed': return tx('rmErrScan', { target: targetName, name, detail })
      case 'remote-exists': return tx('rmErrExists', { remote: json.remote })
      case 'bad-token': return tx('rmErrToken')
      case 'bad-address': return tx('rmErrAddress', { name })
      default: return detail || tx('rmErrGeneric')
    }
  }

  const link = async () => {
    setBusy(true)
    setError(null)
    try {
      const res = await fetch(`${base}/remote-link`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sourceId: linkConn.id, ...(useToken ? { authId: authId.trim(), secret } : {}) }),
      })
      const json = await res.json().catch(() => ({}))

      if (!res.ok || json?.error) { setError(describe(json)); return }
      if (json?.demo) { setDone(tx('rmDemo')); return }

      const row = json.data

      setRemotes(list => (list.some(r => r.name === row.remote) ? list : [...list, { name: row.remote, comment: linkConn.name, host: pbsEndpoint(linkConn.baseUrl)?.host, port: pbsEndpoint(linkConn.baseUrl)?.port }]))
      setDone(tx(row.reused ? 'rmReused' : 'rmLinked', { remote: row.remote }))
      setLinkConn(null)
      setUseToken(false)
      setAuthId('')
      setSecret('')
      onChange({ remote: row.remote, remoteStore: '' })
    } catch (e) {
      setError(e?.message || tx('rmErrGeneric'))
    } finally {
      setBusy(false)
    }
  }

  const tokenReady = !useToken || (authId.trim() && secret)

  return (
    <>
      <FormControl size='small' fullWidth>
        <InputLabel>{tx('rmSource')}</InputLabel>
        <Select label={tx('rmSource')} value={value} onChange={e => pick(e.target.value)} disabled={busy}>
          {remotes.length > 0 && <ListSubheader>{tx('rmGroupRemote')}</ListSubheader>}
          {remotes.map(r => <MenuItem key={r.name} value={`remote:${r.name}`}>{r.name}{r.host ? ` (${r.host})` : ''}</MenuItem>)}
          {remote && !known && <MenuItem value={`remote:${remote}`}>{remote}</MenuItem>}
          {unlinked.length > 0 && <ListSubheader>{tx('rmGroupConn')}</ListSubheader>}
          {unlinked.map(c => <MenuItem key={c.id} value={`conn:${c.id}`} disabled={!canLink}>{c.name || c.id} — {tx('rmNeedLink')}</MenuItem>)}
        </Select>
        {!canLink && unlinked.length > 0 && <FormHelperText>{tx('rmNoPerm')}</FormHelperText>}
      </FormControl>

      {error && <Alert severity='error' sx={{ overflowWrap: 'anywhere' }}>{error}</Alert>}
      {done && <Alert severity='success'>{done}</Alert>}

      {linkConn && (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 4, p: 3, border: 1, borderColor: 'divider', borderRadius: 1 }}>
          <Alert severity='warning'>{tx('rmLinkText', { target: targetName, name: linkConn.name || linkConn.id })}</Alert>
          <FormControlLabel
            control={<Checkbox checked={useToken} onChange={e => setUseToken(e.target.checked)} disabled={busy} />}
            label={tx('rmUseToken')}
          />
          {useToken && (
            <>
              <TextField size='small' label={tx('rmAuthId')} value={authId} onChange={e => setAuthId(e.target.value)} disabled={busy} placeholder='sync@pbs!replication' autoComplete='off' />
              <TextField size='small' type='password' label={tx('rmSecret')} value={secret} onChange={e => setSecret(e.target.value)} disabled={busy} autoComplete='new-password' />
            </>
          )}
          <Box>
            <Button variant='contained' size='small' onClick={() => void link()} disabled={busy || !tokenReady}>{busy ? tx('rmLinking') : tx('rmLink')}</Button>
          </Box>
        </Box>
      )}

      {!linkConn && (stores.length > 0 ? (
        <FormControl size='small' fullWidth>
          <InputLabel>{tx('rmStore')}</InputLabel>
          <Select label={tx('rmStore')} value={remoteStore || ''} onChange={e => onChange({ remote, remoteStore: e.target.value })}>
            {remoteStore && !stores.includes(remoteStore) && <MenuItem value={remoteStore}>{remoteStore}</MenuItem>}
            {stores.map(s => <MenuItem key={s} value={s}>{s}</MenuItem>)}
          </Select>
        </FormControl>
      ) : (
        <TextField size='small' label={tx('rmStore')} value={remoteStore || ''} onChange={e => onChange({ remote, remoteStore: e.target.value })} disabled={!remote} />
      ))}
    </>
  )
}
