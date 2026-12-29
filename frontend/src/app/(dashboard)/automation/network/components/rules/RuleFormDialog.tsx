'use client'

import { NetPanel, netDialog, netSplit, useNetText } from '@/components/moavi/enterprise/network/NetPanels'

import { mt } from '@/components/moavi/MT' // MOAVI: 영어로 박힌 문구의 한국어 표시
import { useTranslations } from 'next-intl'

import {
  Box, Button, Chip, Dialog, DialogTitle, DialogContent, DialogActions,
  FormControl, Grid, InputLabel, MenuItem, Select, TextField, alpha
} from '@mui/material'

import * as firewallAPI from '@/lib/api/firewall'
import LogLevelSelect from '@/components/firewall/LogLevelSelect'
import AliasIpsetAutocomplete, { useAliasIpsetOptions } from './shared/AliasIpsetAutocomplete'
import { actionForType, checkRuleForm } from './shared/ruleFormCheck'

export interface RuleFormData {
  type: string
  action: string
  enable: number
  proto: string
  dport: string
  sport: string
  source: string
  dest: string
  macro: string
  iface: string
  log: string
  comment: string
}

interface RuleFormDialogProps {
  open: boolean
  onClose: () => void
  onSubmit: () => void
  isNew: boolean
  scope: { type: 'cluster' | 'security-group' | 'host' | 'guest'; name?: string }
  rule: RuleFormData
  onRuleChange: (rule: RuleFormData) => void
  securityGroups: firewallAPI.SecurityGroup[]
  aliases: firewallAPI.Alias[]
  ipsets: firewallAPI.IPSet[]
  /** The confirm button's label, over Add / Save (the Firewalling draft keeps the rule until it is published). */
  submitLabel?: string
  /** A first line above the fields (the Firewalling scope picker). */
  header?: React.ReactNode
  submitDisabled?: boolean
}

const scopeColors: Record<string, string> = {
  cluster: '#06b6d4',
  'security-group': '#8b5cf6',
  host: '#f59e0b',
  guest: '#3b82f6',
}

export default function RuleFormDialog({
  open, onClose, onSubmit, isNew, scope, rule, onRuleChange, securityGroups, aliases, ipsets, submitLabel, header, submitDisabled = false
}: RuleFormDialogProps) {
  const t = useTranslations()

  const tr = useNetText()
  const isGroup = rule.type === 'group'
  const scopeColor = scopeColors[scope.type] || '#3b82f6'
  const scopeLabel = scopeLabelOf(scope, t)
  // A security group cannot hold a group rule (PVE groups do not nest); the cluster, a host and a guest can.
  const showGroupType = scope.type !== 'security-group'

  const set = (field: keyof RuleFormData, value: string | number) => {
    onRuleChange({ ...rule, [field]: value })
  }
  // IN/OUT ↔ group: the action means a verdict on one side and a group name on the other, so it is never carried over.
  const setType = (type: string) => {
    onRuleChange({ ...rule, type, action: actionForType(type, rule, securityGroups.map(g => g.group)) })
  }
  const errors = checkRuleForm(rule)
  const invalid = Object.keys(errors).length > 0
  const errorText = (field: keyof typeof errors) => (errors[field] ? t(`networkPage.ruleForm.${errors[field]}`) : undefined)

  const autocompleteOptions = useAliasIpsetOptions(aliases, ipsets)

  return (
    <Dialog open={open} onClose={onClose} maxWidth="lg" fullWidth sx={netDialog}>
      <DialogTitle sx={{ pb: 1 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
          <i className={scope.type === 'cluster' ? 'ri-cloud-line' : 'ri-shield-line'} style={{ fontSize: 20 }} />
          {isNew ? t('networkPage.addRuleTitle') : t('networkPage.editRuleTitle')}
          <Chip label={scopeLabel} size="small" sx={{ ml: 1, height: 22, fontSize: 11, fontWeight: 600, bgcolor: alpha(scopeColor, 0.15), color: scopeColor }} />
        </Box>
      </DialogTitle>
      <DialogContent sx={{ pt: '20px !important' }}>
        {header}
        <Box sx={netSplit}>
        <Box sx={{ display: 'grid', gap: 1.5 }}>
        <NetPanel title={tr('규칙 조건', 'Rule conditions')} icon='shield-line'>
        <Grid container spacing={2} sx={{ p: 2 }}>
          <Grid size={{ xs: 12, sm: 4 }}>
            <FormControl fullWidth size="small">
              <InputLabel>{t('firewall.type')}</InputLabel>
              <Select value={rule.type} label={t('firewall.type')} onChange={(e) => setType(e.target.value)}>
                <MenuItem value="in">IN</MenuItem>
                <MenuItem value="out">OUT</MenuItem>
                {showGroupType && <MenuItem value="group">{t('firewall.typeGroup')}</MenuItem>}
              </Select>
            </FormControl>
          </Grid>
          <Grid size={{ xs: 12, sm: 4 }}>
            <FormControl fullWidth size="small">
              <InputLabel>{t('firewall.action')}</InputLabel>
              {isGroup ? (
                <Select value={rule.action} label={t('firewall.action')} onChange={(e) => set('action', e.target.value)}>
                  {securityGroups.map(sg => (<MenuItem key={sg.group} value={sg.group}>{sg.group}</MenuItem>))}
                </Select>
              ) : (
                <Select value={rule.action} label={t('firewall.action')} onChange={(e) => set('action', e.target.value)}>
                  <MenuItem value="ACCEPT">ACCEPT</MenuItem>
                  <MenuItem value="DROP">DROP</MenuItem>
                  <MenuItem value="REJECT">REJECT</MenuItem>
                </Select>
              )}
            </FormControl>
          </Grid>
          <Grid size={{ xs: 12, sm: 4 }}>
            <FormControl fullWidth size="small">
              <InputLabel>{t('common.active')}</InputLabel>
              <Select value={rule.enable} label={t('common.active')} onChange={(e) => set('enable', Number(e.target.value))}>
                <MenuItem value={1}>{t('networkPage.active')}</MenuItem>
                <MenuItem value={0}>{t('networkPage.inactive')}</MenuItem>
              </Select>
            </FormControl>
          </Grid>
        </Grid>
        </NetPanel>
          {!isGroup && (
            <NetPanel title={tr('출발과 도착', 'Endpoints')} icon='route-line'>
            <Grid container spacing={2} sx={{ p: 2 }}>
              <Grid size={{ xs: 12, sm: 4 }}>
                <FormControl fullWidth size="small">
                  <InputLabel>{t('network.protocol')}</InputLabel>
                  <Select value={rule.proto} label={t('network.protocol')} onChange={(e) => set('proto', e.target.value)}>
                    <MenuItem value="">{t('network.allProtocols')}</MenuItem>
                    <MenuItem value="tcp">TCP</MenuItem>
                    <MenuItem value="udp">UDP</MenuItem>
                    <MenuItem value="icmp">ICMP</MenuItem>
                  </Select>
                </FormControl>
              </Grid>
              <Grid size={{ xs: 12, sm: 4 }}>
                <AliasIpsetAutocomplete
                  options={autocompleteOptions}
                  value={rule.source}
                  onChange={(v) => set('source', v)}
                  label={t('network.source')}
                  placeholder={mt('IP, CIDR, alias...')}
                  error={errorText('source')}
                />
              </Grid>
              <Grid size={{ xs: 12, sm: 4 }}>
                <AliasIpsetAutocomplete
                  options={autocompleteOptions}
                  value={rule.dest}
                  onChange={(v) => set('dest', v)}
                  label={t('network.destination')}
                  placeholder={mt('IP, CIDR, alias...')}
                  error={errorText('dest')}
                />
              </Grid>
              <Grid size={{ xs: 12, sm: 4 }}>
                <TextField fullWidth size="small" label={t('network.destPort')} value={rule.dport} onChange={(e) => set('dport', e.target.value)} placeholder="22, 80, 443..." error={!!errors.dport} helperText={errorText('dport')} />
              </Grid>
              <Grid size={{ xs: 12, sm: 4 }}>
                <TextField fullWidth size="small" label={t('firewall.sourcePort')} value={rule.sport} onChange={(e) => set('sport', e.target.value)} error={!!errors.sport} helperText={errorText('sport')} />
              </Grid>
              <Grid size={{ xs: 12, sm: 4 }}>
                <TextField fullWidth size="small" label={t('firewall.interface')} value={rule.iface} onChange={(e) => set('iface', e.target.value)} placeholder="vmbr0, eth0..." />
              </Grid>
            </Grid>
            </NetPanel>
          )}
          <NetPanel title={tr('기록 및 설명', 'Logging and description')} icon='settings-3-line'>
          <Grid container spacing={2} sx={{ p: 2 }}>
            {!isGroup && (
              <Grid size={{ xs: 12, sm: 4 }}>
                <LogLevelSelect value={rule.log} onChange={(v) => set('log', v)} />
              </Grid>
          )}
          <Grid size={{ xs: 12 }}>
            <TextField fullWidth size="small" label={t('network.comment')} value={rule.comment} onChange={(e) => set('comment', e.target.value)} error={!!errors.comment} helperText={errorText('comment')} />
          </Grid>
        </Grid>
          </NetPanel>
        </Box>
        <NetPanel title={tr('규칙 요약', 'Rule summary')}>
          <Box sx={{ p: 2, display: 'grid', gap: 1.5, fontSize: 13 }} aria-live='polite'>
            <strong>{scopeLabel} · {rule.type.toUpperCase()} · {rule.action}</strong>
            <Box sx={{ color: rule.enable ? 'success.main' : 'text.secondary' }}>{tr('상태', 'Status')} · {t(rule.enable ? 'networkPage.active' : 'networkPage.inactive')}</Box>
            {!isGroup && <>
              <Box>{t('network.source')} · {rule.source || tr('전체', 'Any')} {rule.sport}</Box>
              <Box>{t('network.destination')} · {rule.dest || tr('전체', 'Any')} {rule.dport}</Box>
              <Box>{tr('서비스 유형', 'Service type')} · {rule.proto || tr('전체', 'Any')}</Box>
              {rule.iface && <Box>{t('firewall.interface')} · {rule.iface}</Box>}
              {rule.log && <Box>{tr('로그 수준', 'Log level')} · {rule.log}</Box>}
            </>}
            {rule.comment && <Box>{t('network.comment')} · {rule.comment}</Box>}
          </Box>
        </NetPanel>
        </Box>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={onClose}>{t('common.cancel')}</Button>
        <Button variant="contained" onClick={onSubmit} disabled={submitDisabled || invalid} startIcon={<i className={isNew ? 'ri-add-line' : 'ri-check-line'} />}>
          {submitLabel ?? (isNew ? t('common.add') : t('common.save'))}
        </Button>
      </DialogActions>
    </Dialog>
  )
}

function scopeLabelOf(scope: RuleFormDialogProps['scope'], t: ReturnType<typeof useTranslations>): string {
  if (scope.type === 'cluster') return t('firewall.cluster')
  if (scope.type === 'security-group') return t('firewall.sgPrefix', { name: scope.name ?? '' })
  return scope.name ?? ''
}
