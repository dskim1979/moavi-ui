import { useId, type ReactNode } from 'react'
import { Dialog } from '@mui/material'
import { useTranslations } from 'next-intl'

export const useText = () => useTranslations('storageAtGlance')
export const percent = (rate: number | null) => (rate == null ? '—' : rate.toFixed(1) + '%')
export const width = (value: number) => Math.max(0, Math.min(100, value || 0)) + '%'

const names: Record<string, string> = {
  lvm: 'LVM',
  lvmthin: 'LVM Thin',
  zfs: 'ZFS',
  zfspool: 'ZFS Pool',
  nfs: 'NFS',
  cifs: 'CIFS/SMB',
  glusterfs: 'GlusterFS',
  iscsi: 'iSCSI',
  iscsidirect: 'iSCSI Direct',
  rbd: 'Ceph RBD',
  cephfs: 'CephFS',
  pbs: 'PBS',
  btrfs: 'Btrfs'
}
export const typeName = (type: string, directory: string) => (type === 'dir' ? directory : names[type] || type)

export function Icon({ name }: { name: string }) {
  return <i aria-hidden='true' className={'ri-' + name + (name === 'list-check-3' ? '' : '-line')} />
}

export function Meter({ rate }: { rate: number | null }) {
  return (
    <span className={'st-meter ' + (rate >= 90 ? 'hot' : rate >= 75 ? 'warm' : '')}>
      <span style={{ width: width(rate) }} />
    </span>
  )
}

export function Card({
  icon,
  title,
  extra,
  action,
  children
}: {
  icon: string
  title: ReactNode
  extra?: ReactNode
  action?: ReactNode
  children: ReactNode
}) {
  return (
    <section className='st-card'>
      <div className='st-head'>
        <Icon name={icon} />
        <h2>{title}</h2>
        {extra}
        <div className='st-end'>{action}</div>
      </div>
      {children}
    </section>
  )
}

export function Popup({
  title,
  close,
  children,
  wide = false
}: {
  title: string
  close: () => void
  children: ReactNode
  wide?: boolean
}) {
  const t = useText()
  const id = useId()
  return (
    <Dialog
      open
      onClose={close}
      scroll='body'
      aria-labelledby={id}
      maxWidth={false}
      PaperProps={{
        sx: { width: wide ? 960 : 740, m: '2vw', maxWidth: '96vw', borderRadius: '13px', overflow: 'visible' }
      }}
    >
      <div className='st-view st-popup'>
        <div className='st-head'>
          <h2 id={id}>{title}</h2>
          <button className='st-end' aria-label={t('close')} onClick={close}>
            <Icon name='close' />
          </button>
        </div>
        <div className='st-body'>{children}</div>
      </div>
    </Dialog>
  )
}
