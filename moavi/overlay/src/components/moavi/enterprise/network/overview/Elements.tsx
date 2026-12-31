const paths = {
  shield: 'M12 2 3.5 5v6q0 7 8.5 11 8.5-4 8.5-11V5Z M8 12l3 3 5-6',
  gauge: 'M3 18a10 10 0 1 1 18 0Z M12 14l5-6 M6 12h1 M11 6h1',
  arrows: 'M3 7h17l-4-4M21 17H4l4 4',
  gear: 'M9 3l.5-1h5l.7 2.5 2.2 1.3 2.5-.5 2.3 4-1.9 1.9v2l1.9 1.9-2.4 4-2.5-.6-2.1 1.2-.7 2.3h-5l-.7-2.3-2.1-1.2-2.5.6-2.4-4 1.9-1.9v-2L1.8 9.3l2.3-4 2.5.5L9 4.5Z M15.5 12a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0',
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0Zm-2 5 6 6',
  plus: 'M5 12h14M12 5v14',
  close: 'M5 5l14 14M19 5 5 19',
  chev: 'm9 5 7 7-7 7',
  arrow: 'M3 12h17m-6-6 6 6-6 6',
  back: 'M21 12H4l6-6m-6 6 6 6',
  grid: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  refresh: 'M21 10a9 9 0 0 0-16-4L3 9M3 4v5h5M3 14a9 9 0 0 0 16 4l2-3m0 5v-5h-5',
  check: 'm4 12 5 5L20 6',
  checked: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M7 12l3 3 7-7',
  ban: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M5 5l14 14',
  pending: 'M14 3H5v18h14V8zM14 3v5h5M9 12h6m-6 4h4',
  vm: 'M2 4h20v13H2Z M12 17v4m-5 0h10',
  radar: 'M20 7a9.5 9.5 0 1 1-6-4M17 11a5 5 0 1 1-7-3.6M12 12l8-9M11 12a1 1 0 1 1 2 0 1 1 0 1 1-2 0',
  alert: 'm12 3 10 18H2zM12 9v5m0 3v.1',
  info: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 7v6m0 4v-.3',
  flow: 'M3 3h6v5H3zm12 0h6v5h-6zm0 13h6v5h-6zM6 8v10h9M6 12h6V6h3',
  bars: 'M5 3v18m14-18v18M5 4c8 0 6 5 14 5M5 9c8 0 6-5 14-5M5 18c7 0 7-6 14-6M5 13c8 0 6 5 14 5',
  pause: 'M8 5v14M16 5v14',
  play: 'M6 4v16l14-8z',
  expand: 'M4 10V4h6m4 0h6v6m0 4v6h-6m-4 0H4v-6',
  sun: 'M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0M12 1v2m0 18v2M1 12h2m18 0h2M4 4l1.5 1.5m13 13L20 20m0-16-1.5 1.5m-13 13L4 20',
  moon: 'M20.9 14A9.5 9.5 0 0 1 10 3.1 9.5 9.5 0 1 0 20.9 14Z',
  tune: 'M4 7h8m4 0h4M4 17h4m4 0h8M16 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0M12 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
  clock: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 6v6l4 2',
  route: 'M5 19h3V5h7m-3-3 3 3-3 3m-4 4h12m-3-3 3 3-3 3M5 19a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
  db: 'M4 5a8 3 0 1 0 16 0A8 3 0 1 0 4 5M4 5v14a8 3 0 0 0 16 0V5M4 12a8 3 0 0 0 16 0',
  web: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M2 12h20M12 2q-9 10 0 20 9-10 0-20',
  layers: 'M12 3 2 8l10 5 10-5ZM2 12l10 5 10-5M2 16l10 5 10-5',
  eye: 'M2 12Q12-4 22 12 12 28 2 12M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  pulse: 'M2 12h5L10 3l4 18 3-9h5',
  cloud: 'M7 19a5 5 0 0 1-1-10 7 7 0 0 1 13 2 4 4 0 1 1-1 8z',
  rank: 'M3 20V10h6v10m0 0V4h6v16m0 0v-7h6v7H3',
  pie: 'M10 2a10 10 0 1 0 12 12H10zM14 2v8h8a10 10 0 0 0-8-8',
  out: 'M4 18l15-13M9 5h10v10',
  scan: 'M2 8V3h5m10 0h5v5m0 8v5h-5M7 21H2v-5M2 12h20',
  list: 'M8 5h13M8 12h13M8 19h13M3 5h.5M3 12h.5M3 19h.5',
  lock: 'M4 10h16v11H4zM7 10V7a5 5 0 1 1 10 0v3M12 14v3',
}
export type SymbolName = keyof typeof paths
export function Icon({ name, size = 16, className = '' }: { name: SymbolName; size?: number; className?: string }) {
  return (
    <svg
      className={'ico ' + className}
      aria-hidden
      width={size}
      height={size}
      viewBox='0 0 24 24'
      fill='none'
      stroke='currentColor'
      strokeWidth={name === 'pause' ? 3 : 1.85}
      strokeLinejoin='round'
      strokeLinecap='round'
    >
      <path d={paths[name]} />
    </svg>
  )
}
export function Arrow() {
  return <Icon name='arrow' size={15} className='direction' />
}
export function Switch<T extends string>({
  label,
  items,
  value,
  onChange,
  small,
}: {
  label: string
  items: readonly [T, React.ReactNode][]
  value: T
  onChange: (key: T) => void
  small?: boolean
}) {
  return (
    <div role='group' aria-label={label} className={small ? 'sel small' : 'sel'}>
      {items.map(([key, text]) => (
        <button key={key} className={value === key ? 'on' : ''} aria-pressed={value === key} onClick={() => onChange(key)}>
          {text}
        </button>
      ))}
    </div>
  )
}
export function Cap({
  icon,
  title,
  extra,
  children,
  red,
}: {
  icon: SymbolName
  title: string
  extra?: React.ReactNode
  children?: React.ReactNode
  red?: boolean
}) {
  return (
    <div className='cap'>
      <div className='row'>
        <h2>
          <Icon name={icon} size={19} className={red ? 'red' : ''} />
          {title}
        </h2>
        {extra}
      </div>
      {children}
    </div>
  )
}
