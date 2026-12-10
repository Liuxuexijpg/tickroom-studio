import type { ReactNode } from 'react'
import { Icon } from './Icon'
import { status } from '../domain/selectors'
import type { Project } from '../domain/model'
export function Heading({
  title,
  sub,
  action,
}: {
  title: string
  sub?: string
  action?: ReactNode
}) {
  return (
    <header className="heading">
      <div>
        <h1>{title}</h1>
        {sub && <p>{sub}</p>}
      </div>
      {action}
    </header>
  )
}
export function Panel({
  title,
  action,
  children,
  className = '',
}: {
  title?: string
  action?: ReactNode
  children: ReactNode
  className?: string
}) {
  return (
    <section className={'surface ' + className}>
      {title && (
        <header className="panelTop">
          <h2>{title}</h2>
          {action}
        </header>
      )}
      {children}
    </section>
  )
}
export function Status({ p }: { p: Project }) {
  const label = status(p)
  return (
    <span
      className={
        'state ' +
        (label === '已归档'
          ? ''
          : label === '阻塞' || label === '交付逾期'
            ? 'red'
            : label === '临近交付'
              ? 'amber'
              : 'green')
      }
    >
      ● {label}
    </span>
  )
}
export function Empty({ children }: { children: ReactNode }) {
  return <p className="empty">{children}</p>
}
export function Action({
  children,
  click,
  icon = 'arrow',
}: {
  children: ReactNode
  click: () => void
  icon?: string
}) {
  return (
    <button className="link" onClick={click}>
      {children}
      <Icon name={icon} />
    </button>
  )
}
