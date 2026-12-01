'use client'

// MOAVI 백업 콘솔 — 백업 서버 현황과 백업 정책 보기
//  서버 등록·수정·삭제는 설정 화면에 있으므로 여기서는 현황과 설정으로 가는 링크만 둠
//  정책: 작업마다 저장된 일정·보존 규칙을 모아 보여 주고 편집은 기존 작업 편집으로 연결 (별도 정책 저장소는 없음)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/backup/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useMemo } from 'react'

import Link from 'next/link'
import {
  Box, Button, Chip, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Typography,
} from '@mui/material'

import { combinedEfficiency, jobRetention } from '@/lib/moavi/backupConsole'

import { dedupLabel, scheduleText, useBackupText } from './text'

const NOWRAP = { whiteSpace: 'nowrap' }

export function BackupServersView({ pbsConnections, overview, canManage, onOpenStores, onOpenDetail }) {
  const tx = useBackupText()
  const byId = useMemo(() => new Map(overview.map(e => [e.conn.id, e])), [overview])

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 3, minWidth: 0 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, flexWrap: 'wrap' }}>
        <Typography variant='body2' sx={{ color: 'text.secondary', flex: 1, minWidth: 240 }}>{tx('srvHint')}</Typography>
        {canManage && <Button size='small' variant='outlined' component={Link} href='/settings?tab=connections' startIcon={<i className='ri-settings-3-line' />}>{tx('srvManage')}</Button>}
      </Box>
      <TableContainer sx={{ border: 1, borderColor: 'divider', borderRadius: 1 }}>
        <Table size='small' aria-label={tx('navServers')} sx={{ minWidth: 820 }}>
          <TableHead>
            <TableRow>
              <TableCell>{tx('srvName')}</TableCell>
              <TableCell>{tx('srvAddress')}</TableCell>
              <TableCell>{tx('navDatastores')}</TableCell>
              <TableCell>{tx('dbPoints')}</TableCell>
              <TableCell>{tx('dsDedup')}</TableCell>
              <TableCell>{tx('srvTape')}</TableCell>
              <TableCell align='right'>{tx('dsActions')}</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {pbsConnections.length === 0 && (
              <TableRow><TableCell colSpan={7}><Typography variant='body2' sx={{ color: 'text.secondary', py: 2 }}>{tx('srvNone')}</Typography></TableCell></TableRow>
            )}
            {pbsConnections.map(conn => {
              const entry = byId.get(conn.id)

              return (
                <TableRow key={conn.id} hover>
                  <TableCell><Typography variant='body2' sx={{ fontWeight: 600 }}>{conn.name || conn.id}</Typography></TableCell>
                  <TableCell sx={NOWRAP}>{conn.baseUrl || conn.host || '—'}</TableCell>
                  <TableCell sx={NOWRAP}>{entry ? entry.datastoreRows.length : '—'}</TableCell>
                  <TableCell sx={NOWRAP}>{entry?.points != null ? entry.points.toLocaleString() : '—'}</TableCell>
                  <TableCell sx={NOWRAP} title={tx('dsDedupHint')}>{dedupLabel(entry ? combinedEfficiency(entry.datastoreRows) : null, tx)}</TableCell>
                  <TableCell sx={NOWRAP}>{entry ? tx('srvTapeCount', { drives: entry.drives.length, tapes: entry.media.length }) : '—'}</TableCell>
                  <TableCell align='right' sx={NOWRAP}>
                    <Button size='small' color='inherit' onClick={() => onOpenStores(conn.id)}>{tx('navDatastores')}</Button>
                    <Button size='small' color='inherit' onClick={() => onOpenDetail(conn.id)}>{tx('navPbsAdmin')}</Button>
                  </TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      </TableContainer>
    </Box>
  )
}

export function BackupPoliciesView({ jobs, canEdit, canEditRules, onEdit, onEditRules }) {
  const tx = useBackupText()

  const retentionText = job => {
    const parts = jobRetention(job)

    if (parts) return parts.map(([key, n]) => tx(`keep_${key}`, { n })).join(' · ')
    if (job.type === 'backup') return tx('policyStorageDefault')

    return '—'
  }

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 3, minWidth: 0 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, flexWrap: 'wrap' }}>
        <Typography variant='body2' sx={{ color: 'text.secondary', flex: 1, minWidth: 240 }}>{tx('policyHint')}</Typography>
        {canEditRules && <Button size='small' variant='outlined' startIcon={<i className='ri-settings-3-line' />} onClick={onEditRules}>{tx('policyRules')}</Button>}
      </Box>
      <TableContainer sx={{ border: 1, borderColor: 'divider', borderRadius: 1 }}>
        <Table size='small' aria-label={tx('navPolicies')} sx={{ minWidth: 860 }}>
          <TableHead>
            <TableRow>
              <TableCell>{tx('policyName')}</TableCell>
              <TableCell>{tx('policyType')}</TableCell>
              <TableCell>{tx('policyTarget')}</TableCell>
              <TableCell>{tx('policySchedule')}</TableCell>
              <TableCell>{tx('policyRetention')}</TableCell>
              <TableCell>{tx('policyState')}</TableCell>
              {canEdit && <TableCell align='right'>{tx('dsActions')}</TableCell>}
            </TableRow>
          </TableHead>
          <TableBody>
            {jobs.length === 0 && (
              <TableRow><TableCell colSpan={7}><Typography variant='body2' sx={{ color: 'text.secondary', py: 2 }}>{tx('policyNone')}</Typography></TableCell></TableRow>
            )}
            {jobs.map(job => (
              <TableRow key={job.key} hover>
                <TableCell>
                  <Typography variant='body2' sx={{ fontWeight: 600 }}>{job.name}</Typography>
                  <Typography variant='caption' sx={{ color: 'text.secondary' }}>{job.connName}</Typography>
                </TableCell>
                <TableCell sx={NOWRAP}>{tx(`type_${job.type}`)}</TableCell>
                <TableCell sx={NOWRAP}>{job.target || '—'}</TableCell>
                <TableCell sx={NOWRAP} title={job.schedule || undefined}>{scheduleText(job.schedule, tx) || '—'}</TableCell>
                <TableCell>{retentionText(job)}</TableCell>
                <TableCell><Chip size='small' variant='outlined' color={job.enabled ? 'success' : 'default'} label={job.enabled ? tx('policyOn') : tx('policyOff')} sx={{ height: 20 }} /></TableCell>
                {canEdit && <TableCell align='right'><Button size='small' color='inherit' onClick={() => onEdit(job)}>{tx('edit')}</Button></TableCell>}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>
    </Box>
  )
}
