import { MOAVI_GS_SCOPE } from '@/lib/moavi/version'
import { products } from './ConnectionProduct'

// Each destination retains its original URL name and its own permission check.
export const groups = [
  ['infra', 'ri-server-line', '#2169ed', [
    ['connections', 'all'], ['hardware', 'disks'], ['organizations', 'quota', 'tenants', 'vdc']
  ]],
  ['security', 'ri-shield-keyhole-line', '#8058eb', [
    ['login', 'LDAP · SSO', 'ldap', 'oidc', 'identity'], ['security-policy', 'password'], ['access-control', 'ips']
  ]],
  ['alerts', 'ri-notification-3-line', '#d46a08', [
    ['notifications', 'recipients'], ['alert-thresholds', 'severity'], ['broadcast', 'banner']
  ]],
  ['system', 'ri-database-2-line', '#008c82', [
    ['platform', 'ha'], ['backup', 'export'], ['guest-file-restore', 'agent']
  ]],
  ['analytics', 'ri-line-chart-line', '#496ddc', [
    ['green', 'energy'], ['logs', 'Syslog · sFlow', 'syslog', 'sflow'], ['intelligence', 'model', 'ai', 'mcp']
  ]],
  ['product', 'ri-award-line', '#5d7294', [
    ['license', 'activate'], ['support', 'diagnostics'], ['display', 'theme', 'appearance', 'white-label']
  ]]
]

const names = { ldap: 'LDAP / Active Directory', oidc: 'OIDC / SSO', syslog: 'Syslog / SIEM', sflow: 'sFlow' }
const standard = ['ldap', 'oidc', 'identity', 'notifications', 'green', 'platform']

export function catalog(tabs, h) {
  return groups.map(([key, icon, color, entries]) => {
    const items = entries.flatMap(([id, hint, ...keys]) => {
      const members = (keys.length ? keys : [id]).flatMap(name => {
        const tab = tabs.find(x => x.name === name)
        if (!tab) return []
        const lock = tab.restricted ? h('readonly') : tab.locked ? (standard.includes(name) ? 'Standard' : 'Enterprise') : ''
        return [{ ...tab, title: names[name] || h(name), lock }]
      })
      if (!members.length) return []
      const first = members.find(tab => !tab.lock) || members[0]
      const detail = first.name === 'identity' ? first.title : hint.includes(' · ') ? hint : h(hint)

      return [{ id, title: h(id), detail, members, first, group: h(key) }]
    })
    return { key, icon, color, items }
  }).filter(group => group.items.length)
}

// Only public labels, product names and explicitly allowed connection names are searchable.
export function searchItems(items, connections, h, t, capabilities) {
  const labels = keys => keys.split(' ').map(key => ['settingsIndex.' + key])
  const fields = {
    connections: [
      ['add'], ['port', 'ssh'], ['settingsIndex.sshUser', 'ssh'], ['settings.connectionTabAuth', 'auth'],
      ['settings.apiTokenId', 'token'], ['settings.apiTokenSecret', 'token'], ['settingsIndex.host', 'general'],
      ['settings.connectionCheck.button', 'check'], ['settings.diagnostics.runDiagnostics', 'diagnostic'],
      ['settings.siteRecovery', 'siteRecovery'], ['settings.connectionTabMigrations', 'migrations', 'Standard'],
      ['settings.location', 'location'], ['collect', 'logs', 'Enterprise']
    ],
    hardware: labels('addBmc map period timeout ups disk'),
    tenants: labels('members range'),
    vdc: [['settingsIndex.quotas'], ['settingsIndex.binding'], ...(MOAVI_GS_SCOPE ? [] : [
      ['vdc.storagePoliciesTitle', 'policies'], ['settingsIndex.networks', 'networks'], ['settingsIndex.usage', 'usage-history']
    ])],
    ldap: [['ldap.testConnection'], ['settingsIndex.group'], ['ldap.defaultRole']],
    oidc: [['oidc.issuerUrl'], ['oidc.clientId'], ['oidc.groupMapping'], ['oidc.defaultRole']],
    'security-policy': [['compliance.passwordPolicy'], ['compliance.sessionTimeout'], ['settingsIndex.lockout'],
      ['compliance.trustedProxies'], ['compliance.twoFactorPolicy'], ['settingsIndex.audit'], ['settingsIndex.national']],
    'access-control': [['ips'], ['settingsDetail.note', 'ips'], ['certs'], ['locks'], ['fingerprint', 'certs'],
      ['settingsIndex.expiry', 'certs'], ['settingsDetail.addCa', 'certs'], ['compliance.loginLockouts.unlock', 'locks']],
    notifications: [
      ['settingsMail.mail', 'mail'], ['smtpPort'], ['notifications.smtp.server', 'smtp'], ['notifications.smtp.senderEmail', 'sender'],
      ['notifications.smtp.username', 'user'], ['notifications.smtp.password', 'password'], ['notifications.smtp.senderName', 'senderName'],
      ['settingsMail.security', 'upgrade'], ['notifications.smtp.skipCertErrors', 'skip'], ['notifications.rateLimit', 'rate'],
      ['notifications.smtp.testConnection', 'mail'], ['notifications.smtp.testEmail', 'test'], ['notifications.smtp.sendTest', 'test'],
      ['recipients'], ['types'], ['settingsMail.severity', 'types'], ['settingsIndex.backupMail', 'types'],
      ['settingsMail.title', 'bmc'], ['settingsMail.remind', 'bmc'], ['settingsMail.recovery', 'bmc'],
      ['channels'], ['notifications.channels.title', 'channels'], ['settingsIndex.webhook', 'channels'],
      ['retention'], ['notifications.publicUrl', 'url']
    ],
    'alert-thresholds': labels('cpu memory storage latency ceph'),
    broadcast: [...labels('start end message'), ['settings.broadcast.targetTenants']],
    platform: [['retention'], ['ha'], ['platformStatus.views.database', 'database'], ['settingsIndex.services', 'overview']],
    backup: [['settings.configBackup.exportTitle'], ['settings.configBackup.passphrase'], ['settings.configBackup.importTitle'], ['settingsIndex.before']],
    'guest-file-restore': [['guestFileRestore.methodAgent'], ['guestFileRestore.methodSsh'], ...labels('size concurrency temp')],
    green: [['energy'], ...labels('cost carbon options')],
    syslog: labels('forward'),
    sflow: [...labels('collector'), ['settings.sflow.sampling']],
    ai: [['model'], ...(capabilities.actions ? [['actions'], ['settingsIndex.limit', 'actions']] : [])],
    mcp: labels('external array aiCheck mcpServer'),
    license: [...labels('install offline addons'), ['settings.licenseTab.actions.excludeCluster']],
    support: labels('duration serverLogs download'),
    appearance: [['personal'], ['settings.backgroundTint'], ...labels('mode dark refresh tags baseMap')],
    'white-label': [['logo'], ...labels('app favicon signIn')]
  }
  const requires = (tab, target, edition) => {
    if (tab.lock || !edition || (target === 'logs' ? capabilities.logs : capabilities.migration)) return tab
    return { ...tab, lock: edition }
  }

  return items.flatMap(item => {
    const results = [{ tab: item.first, label: item.title, path: item.group, aliases: item.detail }]
    for (const tab of item.members) {
      const parent = [item.group, item.title].join(' › ')
      const nested = item.members.length > 1 || tab.name !== item.id
      if (nested) results.push({ tab, label: tab.title, path: parent })
      const path = nested ? parent + ' › ' + tab.title : parent
      for (const [key, target = key, edition] of fields[tab.name] || []) {
        const label = key.includes('.') ? t(key) : h(key)
        results.push({ tab: requires(tab, target, edition), label, path, target })
      }
      if (tab.name === 'connections') {
        for (const [type, label] of Object.entries(products)) {
          const edition = ['pve', 'pbs'].includes(type) ? null : 'Standard'
          results.push({ tab: requires(tab, type, edition), type, label, target: 'filter', id: type, path,
            aliases: type === 'pbs' ? 'Proxmox Backup Server' : type === 'pve' ? 'PVE' : '' })
        }
        if (!tab.lock) for (const { name, type, id, product } of connections) {
          results.push({ tab, label: name, type, target: 'select', id, path: path + ' › ' + product, aliases: h('registered') })
        }
      }
    }
    return results
  })
}
