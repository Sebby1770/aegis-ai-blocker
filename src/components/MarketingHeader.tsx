import { useEffect, useRef, useState } from 'react'
import { ArrowUpRight, Menu, ShieldCheck, X } from 'lucide-react'
import { usePathname } from '../router'
import { Link } from './Link'
import './marketing-header.css'

const navItems = [
  { to: '/features', label: 'Features' },
  { to: '/catalog', label: 'Catalog' },
  { to: '/philosophy', label: 'Philosophy' },
  { to: '/pricing', label: 'Pricing' },
]

export function MarketingHeader() {
  const pathname = usePathname().replace(/\/$/, '') || '/'
  const [expanded, setExpanded] = useState(false)
  const header = useRef<HTMLElement>(null)
  const toggle = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!expanded) return
    function dismiss(event: Event) {
      if (!header.current?.contains(event.target as Node)) setExpanded(false)
    }
    function escape(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setExpanded(false)
        toggle.current?.focus()
      }
    }
    const desktop = window.matchMedia('(min-width: 851px)')
    const close = () => setExpanded(false)
    desktop.addEventListener('change', close)
    document.addEventListener('keydown', escape)
    document.addEventListener('pointerdown', dismiss)
    document.addEventListener('focusin', dismiss)
    return () => {
      desktop.removeEventListener('change', close)
      document.removeEventListener('keydown', escape)
      document.removeEventListener('pointerdown', dismiss)
      document.removeEventListener('focusin', dismiss)
    }
  }, [expanded])

  const closeMenu = () => setExpanded(false)

  return (
    <header className="marketing-header" ref={header}>
      <div className="marketing-bar">
        <Link to="/" className="marketing-logo" onNavigate={closeMenu}>
          <ShieldCheck size={32} strokeWidth={2} aria-hidden />
          <span>
            aegis<span>.</span>
          </span>
        </Link>
        <Link
          to="/install"
          className="marketing-install"
          onNavigate={closeMenu}
        >
          Get the app <ArrowUpRight size={16} aria-hidden />
        </Link>
        <button
          ref={toggle}
          type="button"
          className="marketing-menu"
          aria-expanded={expanded}
          aria-controls="marketing-navigation"
          aria-label={expanded ? 'Close menu' : 'Open menu'}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? <X size={21} /> : <Menu size={21} />}
        </button>
        <nav
          id="marketing-navigation"
          aria-label="Primary"
          className="marketing-links"
          data-open={expanded}
        >
          {navItems.map((item) => (
            <Link
              key={item.to}
              to={item.to}
              onNavigate={closeMenu}
              aria-current={pathname === item.to ? 'page' : undefined}
            >
              {item.label}
            </Link>
          ))}
          <Link
            to="/app"
            className="marketing-dashboard"
            onNavigate={closeMenu}
          >
            Dashboard
          </Link>
        </nav>
      </div>
    </header>
  )
}
