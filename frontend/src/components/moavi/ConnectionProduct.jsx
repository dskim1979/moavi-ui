'use client'

import { useTheme } from '@mui/material'

export const products = {
  pve: 'Proxmox VE', pbs: 'PBS', vmware: 'VMware', nutanix: 'Nutanix', hyperv: 'Hyper-V', xcpng: 'Citrix XenServer'
}

export function ProductLogo({ type, size = 18 }) {
  const theme = useTheme()
  if (!Object.hasOwn(products, type)) return null
  const image = type === 'pve' || type === 'pbs'
    ? (theme.palette.mode === 'dark' ? 'proxmox-logo-dark' : 'proxmox-logo')
    : (type === 'vmware' ? 'esxi' : type) + '-logo'

  return <img src={`/images/${image}.svg`} alt='' title={products[type]} width={size} height={size}
    style={{ objectFit: 'contain', flexShrink: 0, verticalAlign: 'middle' }} />
}
