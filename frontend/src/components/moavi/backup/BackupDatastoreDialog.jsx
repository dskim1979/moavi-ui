'use client'

// MOAVI 백업 콘솔 — 데이터스토어 추가·수정 대화상자
//  추가는 PBS 에서 작업으로 진행되므로 끝날 때까지 상태를 읽어 결과를 보여 줌 (요청이 받아들여져도 작업이 실패할 수 있음)
//  이름·경로는 PBS 에서 만든 뒤 바꿀 수 없어 수정은 설명만. GC 일정은 표의 GC 일정 버튼에서
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/backup/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useEffect, useRef, useState } from 'react'

import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, LinearProgress, TextField } from '@mui/material'

import { isValidComment, isValidDatastoreName, isValidDatastorePath } from '@/lib/moavi/pbsAdmin'

import { useBackupText } from './text'

const POLL_MS = 2000
const POLL_LIMIT_MS = 5 * 60 * 1000

async function send(url, method, body) {
  const res = await fetch(url, {
    method,
    ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
  })
  const json = await res.json().catch(() => ({}))

  if (!res.ok || json?.error) throw new Error(json?.error || `HTTP ${res.status}`)

  return json
}

export default function BackupDatastoreDialog({ pbsId, pbsName, store, initialComment = '', onClose, onSaved }) {
  const tx = useBackupText()
  const editing = !!store
  const base = `/api/v1/pbs/${encodeURIComponent(pbsId)}`
  const [name, setName] = useState('')
  const [path, setPath] = useState('')
  const [comment, setComment] = useState(initialComment)
  const [busy, setBusy] = useState(false)
  const [creating, setCreating] = useState(false)
  const [error, setError] = useState(null)
  const [notice, setNotice] = useState(null)
  const alive = useRef(true)

  useEffect(() => {
    alive.current = true

    return () => { alive.current = false }
  }, [])

  // 수정: 경로와 최신 설명 읽기
  useEffect(() => {
    if (!editing) return
    let stop = false

    send(`${base}/datastore-config/${encodeURIComponent(store)}`, 'GET')
      .then(json => {
        if (stop || !json?.data || Array.isArray(json.data)) return
        setPath(json.data.path || '')
        setComment(json.data.comment ?? initialComment)
      })
      .catch(e => { if (!stop) setError(e.message) })

    return () => { stop = true }
  }, [base, editing, store, initialComment])

  const nameBad = !editing && name !== '' && !isValidDatastoreName(name)
  const pathBad = !editing && path !== '' && !isValidDatastorePath(path)
  const commentBad = !isValidComment(comment)
  const ready = !commentBad && (editing || (isValidDatastoreName(name) && isValidDatastorePath(path)))

  const waitForTask = async upid => {
    const deadline = Date.now() + POLL_LIMIT_MS

    while (alive.current && Date.now() < deadline) {
      const json = await send(`${base}/tasks/${encodeURIComponent(upid)}/log?limit=1`, 'GET').catch(() => null)
      const status = json?.data?.status

      if (status?.status === 'stopped') return status.exitstatus === 'OK' ? 'ok' : status.exitstatus || 'unknown'
      await new Promise(resolve => setTimeout(resolve, POLL_MS))
    }

    return 'timeout'
  }

  const submit = async () => {
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      if (editing) {
        const json = await send(`${base}/datastore-config/${encodeURIComponent(store)}`, 'PUT', { comment })

        if (!json?.demo) onSaved(tx('dsSaved'))
        else onClose()

        return
      }
      const json = await send(`${base}/datastore-config`, 'POST', { name, path, ...(comment ? { comment } : {}) })

      if (json?.demo) { onClose(); return }
      const upid = json?.data?.upid

      if (!upid) { onSaved(tx('dsCreated', { name })); return }
      setCreating(true)
      const result = await waitForTask(upid)

      if (!alive.current) return
      setCreating(false)
      if (result === 'ok') onSaved(tx('dsCreated', { name }))
      else if (result === 'timeout') setNotice(tx('dsStillRunning'))
      else setError(tx('dsCreateFailed', { detail: result }))
    } catch (e) {
      if (alive.current) setError(e.message)
    } finally {
      if (alive.current) { setBusy(false); setCreating(false) }
    }
  }

  return (
    <Dialog open onClose={busy ? undefined : onClose} maxWidth='sm' fullWidth>
      <DialogTitle>{editing ? tx('dsEditTitle', { name: store }) : tx('dsAddTitle', { name: pbsName })}</DialogTitle>
      <DialogContent>
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 4, pt: 3 }}>
          {error && <Alert severity='error' sx={{ overflowWrap: 'anywhere' }}>{error}</Alert>}
          {notice && <Alert severity='info'>{notice}</Alert>}
          <TextField
            size='small'
            label={tx('dsFieldName')}
            value={editing ? store : name}
            onChange={e => setName(e.target.value.trim())}
            disabled={editing || busy}
            error={nameBad}
            helperText={editing ? tx('dsLocked') : tx('dsFieldNameHelp')}
            required={!editing}
          />
          <TextField
            size='small'
            label={tx('dsFieldPath')}
            value={path}
            onChange={e => setPath(e.target.value.trim())}
            disabled={editing || busy}
            error={pathBad}
            placeholder='/mnt/datastore/main'
            helperText={editing ? tx('dsLocked') : tx('dsFieldPathHelp')}
            required={!editing}
          />
          <TextField
            size='small'
            label={tx('dsFieldComment')}
            value={comment}
            onChange={e => setComment(e.target.value)}
            disabled={busy}
            error={commentBad}
            helperText={commentBad ? tx('dsBadComment') : ' '}
          />
          {!editing && !creating && <Alert severity='info'>{tx('dsAddHint')}</Alert>}
          {creating && (
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
              <LinearProgress />
              <Alert severity='info'>{tx('dsCreating')}</Alert>
            </Box>
          )}
        </Box>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>{notice ? tx('dsClose') : tx('cancel')}</Button>
        {!notice && <Button variant='contained' onClick={() => void submit()} disabled={busy || !ready}>{editing ? tx('dsSave') : tx('dsCreate')}</Button>}
      </DialogActions>
    </Dialog>
  )
}
