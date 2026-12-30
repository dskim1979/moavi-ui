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
  const fields = {
    connections: [
      ['add'], ['port', 'ssh'], ['settings.connectionTabAuth', 'auth'], ['settings.siteRecovery', 'siteRecovery'],
      ['settings.location', 'location'], ...(capabilities.logs ? [['collect', 'logs']] : [])
    ],
    'access-control': [['ips'], ['certs'], ['locks'], ['fingerprint', 'certs'], ['CA', 'certs']],
    'security-policy': [['password']],
    notifications: [
      ['smtpPort'], ['notifications.smtp.server', 'smtp'], ['notifications.smtp.senderEmail', 'sender'],
      ['recipients'], ['types'], ['channels'], ['retention'], ['notifications.publicUrl', 'url']
    ],
    platform: [['retention'], ['ha']],
    ai: [['model'], ...(capabilities.actions ? [['actions']] : [])],
    appearance: [['personal']], 'white-label': [['logo']]
  }

  return items.flatMap(item => {
    const results = [{ tab: item.first, label: item.title, path: item.group, aliases: item.detail }]
    for (const tab of item.members) {
      const parent = [item.group, item.title].join(' › ')
      if (item.members.length > 1 || tab.name !== item.id) results.push({ tab, label: tab.title, path: parent })
      for (const [key, target = key] of fields[tab.name] || []) {
        const label = key === 'CA' ? key : key.includes('.') ? t(key) : h(key)
        results.push({ tab, label, path: parent, target })
      }
      if (tab.name === 'connections' && !tab.lock) {
        for (const { name, type, id, product } of connections) {
          results.push({ tab, label: name, type, target: 'select', id, path: parent + ' › ' + product, aliases: h('registered') })
        }
      }
    }
    return results
  })
}
