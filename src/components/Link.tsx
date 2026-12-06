import type { MouseEvent, ReactNode } from 'react'
import { preloadDashboardPage } from '../dashboard-routes'
import { navigate } from '../router'

type LinkProps = {
  to: string
  className?: string
  children: ReactNode
  onNavigate?: () => void
  'aria-current'?: 'page' | 'step'
}

export function Link({ to, className, children, onNavigate, 'aria-current': ariaCurrent }: LinkProps) {
  const handleClick = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) {
      return
    }

    event.preventDefault()
    onNavigate?.()
    navigate(to)
  }

  return (
    <a
      href={to}
      className={className}
      onClick={handleClick}
      onFocus={() => preloadDashboardPage(to)}
      onPointerEnter={() => preloadDashboardPage(to)}
      aria-current={ariaCurrent}
    >
      {children}
    </a>
  )
}
