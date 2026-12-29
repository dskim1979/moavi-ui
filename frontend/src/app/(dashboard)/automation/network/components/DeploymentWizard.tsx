'use client'

import { NetMetrics, NetPanel, netDialog, netSplit, useNetText } from '@/components/moavi/enterprise/network/NetPanels'

import { useEffect, useState, useCallback } from 'react'
import { useTranslations } from 'next-intl'

import {
  TextField, Alert, Avatar, Box, Button, Chip, CircularProgress, Dialog, DialogContent, DialogTitle, IconButton, Step, StepLabel, Stepper,
  Typography, useTheme, alpha,
} from '@mui/material'

import * as firewallAPI from '@/lib/api/firewall'
import { microsegApi } from '@/lib/microseg/api'

import { preflightMessage } from './microseg/preflightModel'
import { moaviText } from '@/lib/moavi/theme/readableColor'

const STEPS = ['stepAnalysis', 'stepActivate', 'stepDone'] as const

interface DeploymentWizardProps {
  open: boolean
  onClose: () => void
  connectionName?: string
  selectedConnection: string
  clusterOptions: firewallAPI.ClusterOptions | null
  clusterRules: firewallAPI.FirewallRule[]
  nodesList: string[]
  firewallMode: firewallAPI.FirewallMode
  onComplete: () => void
}

/** What the wizard knows of a node's own firewall: off (`enable: 0`), on once the cluster firewall is, or not read. */
export type NodeFirewall = 'off' | 'follows' | 'unknown'

/**
 * A node's firewall is off only with an explicit `enable: 0` in its options: an absent value means it turns on with the
 * cluster firewall (PVE, Firewall.pm).
 */
export function nodeFirewallOf(options: Pick<firewallAPI.NodeOptions, 'enable'> | null | undefined): NodeFirewall {
  if (!options) return 'unknown'
  // PVE may hand the flag as a number or as its text.
  return Number(options.enable) === 0 && options.enable !== undefined && options.enable !== null ? 'off' : 'follows'
}

/** Reads the firewall options of each node once the wizard opens; a node that cannot be read is `unknown`. */
function useNodeFirewalls(open: boolean, round: number, connection: string, nodes: string[]) {
  const [states, setStates] = useState<Record<string, NodeFirewall> | null>(null)
  const key = nodes.join(',')
  useEffect(() => {
    if (!open || !connection) return
    let cancelled = false
    setStates(null)
    void Promise.all(nodes.map(async node => {
      try {
        return [node, nodeFirewallOf(await firewallAPI.getNodeOptions(connection, node))] as const
      } catch {
        return [node, 'unknown'] as const
      }
    })).then(entries => { if (!cancelled) setStates(Object.fromEntries(entries)) })
    return () => { cancelled = true }
    // `key` stands for the node list: a new array of the same nodes must not read them again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, round, connection, key])
  return open ? states : null
}

type TrafficLine = { key: string; values?: Record<string, string | number> }

/**
 * What the nodes' own firewalls would cut between the nodes once the cluster firewall is on (the node traffic check of
 * the micro-segmentation preflight): null while it is read, the sentences of a failed check otherwise. A check that
 * cannot be read, passes or only doubts says nothing here: the wizard then behaves as before.
 */
function useTrafficCut(open: boolean, round: number, connection: string) {
  const [cut, setCut] = useState<{ connection: string; lines: TrafficLine[] } | null>(null)
  useEffect(() => {
    if (!open || !connection) return
    let cancelled = false
    setCut(null)
    microsegApi(connection).getPreflight().then(
      checks => {
        const check = checks.find(c => c.id === 'node_traffic')
        const message = check?.status === 'fail' ? preflightMessage(check) : null
        // The sentence on what to do is the wizard's own.
        const lines = (message?.detail ? [message.detail, ...(message.more ?? [])] : []).filter(l => l.key !== 'checks.node_traffic.fix')
        if (!cancelled) setCut({ connection, lines })
      },
      () => { if (!cancelled) setCut({ connection, lines: [] }) },
    )
    return () => { cancelled = true }
  }, [open, round, connection])
  return open && cut?.connection === connection ? cut.lines : null
}

/**
 * Turns the cluster firewall on, which the guests' firewalls (and the micro-segmentation) need. It writes nothing else:
 * no cluster rule, no inbound policy, nothing on the nodes. Those apply to the nodes only, and ProxCenter leaves the
 * nodes' firewalls alone. The analysis says which nodes have their own firewall on once the cluster firewall is (no
 * `enable: 0`), since PVE then filters them with what their admin set up; and it refuses to go on when those firewalls
 * would cut what the nodes exchange between themselves (Ceph, migration on its own network).
 */
export default function DeploymentWizard({ open, onClose, selectedConnection, connectionName, clusterOptions, nodesList, onComplete }: DeploymentWizardProps) {
  const theme = useTheme()
  const tr = useNetText()
  const [typed, setTyped] = useState('')
  const [round, setRound] = useState(0)
  const t = useTranslations('deployWizard')
  const tPreflight = useTranslations('microsegPilot.preflight')

  const [activeStep, setActiveStep] = useState(0)
  const [activating, setActivating] = useState(false)
  const [activateError, setActivateError] = useState(false)
  const [activated, setActivated] = useState(false)
  const nodeFirewalls = useNodeFirewalls(open, round, selectedConnection, nodesList)
  const trafficCut = useTrafficCut(open, round, selectedConnection)
  const cutText = (trafficCut ?? []).map(line => tPreflight(line.key, line.values)).join(' ')
  const following = nodeFirewalls ? Object.entries(nodeFirewalls).filter(([, s]) => s === 'follows').map(([n]) => n).sort((a, b) => a.localeCompare(b)) : []
  const unknown = nodeFirewalls ? Object.entries(nodeFirewalls).filter(([, s]) => s === 'unknown').map(([n]) => n).sort((a, b) => a.localeCompare(b)) : []

  const handleClose = useCallback(() => {
    onClose()
    setTyped('')
    setTimeout(() => {
      setActiveStep(0)
      setActivating(false)
      setActivateError(false)
      setActivated(false)
    }, 300)
  }, [onClose])

  const handleActivate = async () => {
    setActivating(true)
    setActivateError(false)
    try {
      await firewallAPI.updateClusterOptions(selectedConnection, { enable: 1 })
      setActivated(true)
      setActiveStep(2)
      onComplete()
    } catch {
      setActivateError(true)
    } finally {
      setActivating(false)
    }
  }

  const handleSkipActivation = () => {
    setActiveStep(2)
    onComplete()
  }

  const line = (icon: string, color: string, text: string, testId?: string) => (
    <Box data-testid={testId} sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
      <Avatar sx={{ width: 32, height: 32, bgcolor: alpha(color, 0.15) }}>
        <i className={icon} style={{ fontSize: 16, color: moaviText(color) }} />
      </Avatar>
      <Typography variant='body2'>{text}</Typography>
    </Box>
  )

  const renderAnalysis = () => (
    <Box sx={{ py: 2 }}>
      <NetMetrics items={[
        { label: tr('클러스터 방화벽', 'Cluster firewall'), value: clusterOptions == null ? '—' : Number(clusterOptions.enable) ? tr('켜짐', 'On') : tr('꺼짐', 'Off'), icon: 'shield-line' },
        { label: tr('전체 노드', 'Nodes'), value: nodesList.length, icon: 'server-line' },
        { label: tr('클러스터 설정 따름', 'Follows cluster'), value: nodeFirewalls ? following.length : '—', total: nodesList.length },
        { label: tr('꺼진 노드', 'Disabled'), value: nodeFirewalls ? Object.values(nodeFirewalls).filter(s => s === 'off').length : '—', color: 'warning.main', total: nodesList.length },
        { label: tr('확인 불가', 'Unknown'), value: nodeFirewalls ? unknown.length : '—', color: 'warning.main', icon: 'question-line' },
      ]} />
      <Box sx={{ ...netSplit, gridTemplateColumns: { xs: 'minmax(0,1fr)', md: '1fr 1fr' }, mb: 2 }}>
      <NetPanel title={tr('노드별 적용 영향', 'Impact by node')} icon="server-line" action={<Button size="small" disabled={!nodeFirewalls || !trafficCut} onClick={() => setRound(v => v + 1)}>{tr('다시 확인', 'Recheck')}</Button>}>
        <Box component="table" sx={{ width: '100%', textAlign: 'left', borderCollapse: 'collapse', '& td': { borderTop: '1px solid var(--mui-palette-divider)' } }}>
          <thead><tr><th>{tr('노드', 'Node')}</th><th>{tr('현재 설정', 'Current')}</th><th>{tr('활성화 후', 'After activation')}</th></tr></thead>
          <tbody>{nodesList.map(node => {
            const state = nodeFirewalls?.[node]
            const follows = state === 'follows'
            const known = state && state !== 'unknown'
            return <tr key={node}><td>{node}</td><td>{known ? follows ? tr('클러스터 설정 따름', 'Follows cluster') : tr('꺼짐', 'Off') : '—'}</td>
              <td>{known ? follows ? tr('켜짐', 'On') : tr('꺼짐 유지', 'Stays off') : '—'}</td></tr>
          })}</tbody>
        </Box>
      </NetPanel>
      <NetPanel title={t('analysisTitle')} icon="shield-check-line">
      <Box sx={{ p: 1.5 }}>
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, mb: 3 }}>
        {line('ri-server-line', '#3b82f6', t('analysisNodes', { count: nodesList.length }))}
        {line('ri-shield-cross-line', '#ef4444', t('analysisFirewallOff'))}
        {nodeFirewalls === null
          ? <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, pl: 0.5 }}><CircularProgress size={18} /><Typography variant='body2' color='text.secondary'>{t('analysisNodesReading')}</Typography></Box>
          : line('ri-node-tree', following.length + unknown.length > 0 ? '#f59e0b' : '#22c55e',
            following.length + unknown.length > 0 ? t('analysisNodesFollow', { count: following.length, nodes: following.join(', ') }) : t('analysisNodesOff'), 'wizard-node-firewalls')}
      </Box>
      <Alert severity='info' sx={{ mb: 2 }}>{t('analysisInfo')}</Alert>
      {following.length > 0 && <Alert severity='warning' data-testid='wizard-nodes-follow' sx={{ mb: 2 }}>{t('analysisNodesWarning', { nodes: following.join(', ') })}</Alert>}
      {unknown.length > 0 && <Alert severity='warning' sx={{ mb: 2 }}>{t('analysisNodesUnknown', { nodes: unknown.join(', ') })}</Alert>}
      {trafficCut === null && <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, pl: 0.5, mb: 2 }}><CircularProgress size={18} /><Typography variant='body2' color='text.secondary'>{t('trafficReading')}</Typography></Box>}
      {cutText !== '' && <Alert severity='error' data-testid='wizard-traffic-cut' sx={{ mb: 2 }}>{t('trafficCut')} {cutText}</Alert>}
      </Box></NetPanel></Box>
      <Box sx={{ display: 'flex', justifyContent: 'flex-end', gap: 1 }}>
        <Button variant='text' onClick={handleClose}>{t('cancel')}</Button>
        <Button variant='contained' onClick={() => setActiveStep(1)} disabled={nodeFirewalls === null || trafficCut === null || cutText !== ''}>{t('next')}</Button>
      </Box>
    </Box>
  )

  const renderActivate = () => (
    <Box sx={{ py: 2 }}>
      <Typography variant='h6' sx={{ fontWeight: 700, mb: 2 }}>{t('activateTitle')}</Typography>
      <Typography variant='body2' sx={{ mb: 2 }}>{t('activateDescription')}</Typography>
      {connectionName && <TextField fullWidth size="small" sx={{ mb: 2 }} label={tr('확인할 사이트 이름', 'Confirm site name')} helperText={tr('다음 이름을 입력하세요. ', 'Enter the following name. ') + connectionName} value={typed} onChange={e => setTyped(e.target.value)} />}
      <Button disabled={activating} onClick={() => setActiveStep(0)}>{tr('이전', 'Back')}</Button>
      {activateError && <Alert severity='error' sx={{ mb: 2 }}>{t('activateFailed')}</Alert>}
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <Button variant='text' onClick={handleSkipActivation} sx={{ fontSize: 12, color: 'text.secondary' }}>{t('activateSkip')}</Button>
        <Button
          variant='contained'
          color='warning'
          onClick={handleActivate}
          disabled={activating || (!!connectionName && typed !== connectionName)}
          startIcon={activating ? <CircularProgress size={16} color='inherit' /> : <i className='ri-shield-flash-line' />}
        >
          {activating ? t('activating') : t('activateButton')}
        </Button>
      </Box>
    </Box>
  )

  const renderDone = () => (
    <Box sx={{ py: 2, textAlign: 'center' }}>
      <Avatar sx={{ width: 64, height: 64, bgcolor: alpha(activated ? '#22c55e' : theme.palette.text.disabled, 0.15), mx: 'auto', mb: 2 }}>
        <i className={activated ? 'ri-check-double-line' : 'ri-shield-cross-line'} style={{ fontSize: 32, color: moaviText(activated ? 'var(--mui-palette-success-main)' : theme.palette.text.disabled) }} />
      </Avatar>
      <Typography variant='h6' sx={{ fontWeight: 700, mb: 3 }}>{t('doneTitle')}</Typography>
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1, mb: 3, alignItems: 'center' }}>
        <Chip
          icon={<i className={activated ? 'ri-shield-check-line' : 'ri-shield-cross-line'} style={{ fontSize: 14 }} />}
          label={activated ? t('doneFirewallEnabled') : t('doneFirewallNotEnabled')}
          color={activated ? 'success' : 'default'}
          sx={{ height: 28 }}
        />
      </Box>
      <Button variant='outlined' onClick={handleClose}>{t('doneClose')}</Button>
    </Box>
  )

  return (
    <Dialog sx={netDialog} open={open} onClose={activating ? undefined : handleClose} maxWidth='md' fullWidth>
      <DialogTitle sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', pb: 1 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <i className='ri-shield-flash-line' style={{ fontSize: 22, color: theme.palette.warning.main }} />
          <Typography variant='h6' sx={{ fontWeight: 700 }}>{t('dialogTitle')}{connectionName && ' · ' + connectionName}</Typography>
        </Box>
        {!activating && <IconButton onClick={handleClose} size='small' aria-label={t('cancel')}><i className='ri-close-line' /></IconButton>}
      </DialogTitle>

      <Stepper activeStep={activeStep} alternativeLabel sx={{ px: 3, pb: 2 }}>
        {STEPS.map(key => <Step key={key}><StepLabel>{t(key)}</StepLabel></Step>)}
      </Stepper>

      <DialogContent sx={{ pt: 0 }}>
        {activeStep === 0 && renderAnalysis()}
        {activeStep === 1 && renderActivate()}
        {activeStep === 2 && renderDone()}
      </DialogContent>
    </Dialog>
  )
}
