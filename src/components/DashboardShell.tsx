import { guest } from '../lib/workspace'
import { compileImpact } from '../lib/impact'
import { useEffect, useState, type ReactNode } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  LockKeyhole,
  LayoutDashboard,
  Layers3,
  ScanSearch,
  Columns3,
  CalendarDays,
  CalendarClock,
  Menu,
  X,
  FlaskConical,
  MonitorSmartphone,
  Route,
  Library,
  FileDown,
  HardDrive,
  ShieldCheck,
  SlidersHorizontal,
  Undo2,
  Redo2,
  UserRound,
  WifiOff,
} from 'lucide-react'
import { buildExport, extensionForFormat, rulePack } from '../lib/blocklists'
import { downloadText } from '../lib/download'
import { useRules } from '../lib/rules-context'
import { useSaas } from '../lib/saas-context'
import { usePathname } from '../router'
import { Link } from './Link'
import './dashboard.css'
import { QuickFind } from './QuickFind'

const navItems = [
  { to: '/app', label: 'Overview', Icon: LayoutDashboard },
  { to: '/app/spaces', label: 'Spaces', Icon: Layers3 },
  { to: '/app/time', label: 'Time finder', Icon: CalendarClock },
  { to: '/app/setup', label: 'Setup', Icon: Route },
  { to: '/app/planner', label: 'Planner', Icon: Columns3 },
  { to: '/app/week', label: 'Week', Icon: CalendarDays },
  { to: '/app/lab', label: 'Policy lab', Icon: FlaskConical },
  { to: '/app/devices', label: 'Devices', Icon: MonitorSmartphone },
  { to: '/app/impact', label: 'Impact', Icon: ScanSearch },
  { to: '/app/protection', label: 'Protection', Icon: ShieldCheck },
  { to: '/app/blocklists', label: 'Exports', Icon: FileDown },
  { to: '/app/library', label: 'Library', Icon: Library },
  ...(import.meta.env.VITE_AEGIS_PILOT_ENABLED === 'true'
    ? [{ to: '/app/pilot', label: 'Browser pilot', Icon: HardDrive }]
    : []),
  { to: '/app/account', label: 'Account', Icon: UserRound },
]

type CheckoutBanner = 'activating' | 'pending' | 'active' | 'cancelled' | null

export function DashboardShell({ children }: { children: ReactNode }) {
  const pathname = usePathname().replace(/\/$/, '') || '/'
  const { licensed, session, checkoutLoading, startCheckout, refreshEntitlement, showToast } =
    useSaas()
  const rules = useRules()
  const { activeDomains, activeAllowed, exportFormat } = rules
  const [menuOpen, setMenuOpen] = useState(false)
  useEffect(() => {
    const close = () => setMenuOpen(false)
    window.addEventListener('popstate', close)
    return () => window.removeEventListener('popstate', close)
  }, [])
  const [online, setOnline] = useState(navigator.onLine)

  useEffect(() => {
    const update = () => setOnline(navigator.onLine)
    window.addEventListener('online', update)
    window.addEventListener('offline', update)
    return () => {
      window.removeEventListener('online', update)
      window.removeEventListener('offline', update)
    }
  }, [])

  // Returning from Stripe: read the redirect marker once, then poll the
  // entitlement until the webhook lands (usually seconds).
  const [checkoutBanner, setCheckoutBanner] = useState<CheckoutBanner>(() => {
    const checkout = new URLSearchParams(window.location.search).get('checkout')

    if (checkout === 'success') {
      return 'activating'
    }

    return checkout === 'cancelled' ? 'cancelled' : null
  })

  if ((checkoutBanner === 'activating' || checkoutBanner === 'pending') && licensed) {
    setCheckoutBanner('active')
  }

  useEffect(() => {
    if (new URLSearchParams(window.location.search).has('checkout')) {
      window.history.replaceState({}, '', window.location.pathname)
    }
  }, [])

  useEffect(() => {
    if (checkoutBanner !== 'activating' || licensed || !session) {
      return
    }

    let attempts = 0
    const timer = window.setInterval(() => {
      attempts += 1
      void refreshEntitlement()

      if (attempts >= 12) {
        window.clearInterval(timer)
        setCheckoutBanner('pending')
      }
    }, 2500)

    return () => window.clearInterval(timer)
  }, [checkoutBanner, licensed, refreshEntitlement, session])

  const downloadRules = () => {
    if (
      compileImpact(rules)
        .check(exportFormat)
        .some((c) => c.verdict !== 'pass')
    ) {
      showToast('Check your requirements in Exports before downloading.')
      return
    }
    downloadText(
      `aegis-ai-blocker-${exportFormat}.${extensionForFormat(exportFormat)}`,
      buildExport(exportFormat, activeDomains, activeAllowed),
    )
    showToast('Rules downloaded')
  }

  return (
    <main className="app-shell aegis-dashboard">
      <a className="skip-link" href="#dashboard-content">
        Skip to workspace
      </a>
      <aside className="sidebar" aria-label="Aegis navigation">
        <Link to="/" className="brand-lockup brand-link">
          <div className="brand-mark" aria-hidden="true">
            <ShieldCheck size={25} strokeWidth={2.25} />
          </div>
          <div>
            <p className="brand-name">
              aegis<span className="brand-dot">.</span>
            </p>
          </div>
        </Link>

        <QuickFind pages={navItems} />
        <button
          className="qf-menu"
          aria-label="Navigation menu"
          aria-expanded={menuOpen}
          aria-controls="dashboard-links"
          onClick={() => setMenuOpen(!menuOpen)}
        >
          {menuOpen ? <X size={21} /> : <Menu size={21} />}
        </button>
        <nav
          id="dashboard-links"
          data-open={menuOpen}
          className="nav-list"
          data-pilot={navItems.some((item) => item.to === '/app/pilot')}
          aria-label="Dashboard pages"
        >
          {navItems.map(({ to, label, Icon }) => (
            <Link
              key={to}
              onNavigate={() => setMenuOpen(false)}
              to={to}
              aria-current={pathname === to ? 'page' : undefined}
              className={`nav-item ${pathname === to ? 'active' : ''}`}
            >
              <Icon size={18} />
              {label}
            </Link>
          ))}
        </nav>

        <div className="sidebar-pack">
          <span className="eyebrow">THE RULE LIBRARY</span>
          <strong>Pack {rulePack.version}</strong>
          <p>Updated {rulePack.updatedAt}</p>
          <Link to="/catalog">Explore the catalog ↗</Link>
        </div>
        <section className="license-panel">
          <div className="license-icon" aria-hidden="true">
            {licensed ? <ShieldCheck size={20} /> : <LockKeyhole size={20} />}
          </div>
          <p className="panel-title">Lifetime license</p>
          <p className="license-state">
            {licensed ? 'Active — verified by server' : 'Purchase required'}
          </p>
          <button
            className="soft-button"
            type="button"
            disabled={checkoutLoading}
            onClick={licensed ? downloadRules : () => void startCheckout()}
          >
            {licensed ? 'Download rules' : checkoutLoading ? 'Starting…' : 'Buy lifetime'}
          </button>
          <Link to="/changelog" className="sidebar-whats-new">
            <SlidersHorizontal size={13} />
            What&apos;s new
          </Link>
        </section>
      </aside>

      <section
        className="workspace"
        id="dashboard-content"
        data-draft-status={rules.draftStatus}
        tabIndex={-1}
      >
        <div className="workspace-bar">
          <span>
            Workspace <span aria-hidden="true">/</span>{' '}
            <strong>{navItems.find((item) => item.to === pathname)?.label}</strong>
          </span>
          <span className="workspace-status">
            {online ? <HardDrive size={15} /> : <WifiOff size={15} />}
            {guest
              ? 'Guest · temporary session'
              : rules.draftStatus === 'saving'
                ? 'Saving draft…'
                : online
                  ? 'Editing in this browser'
                  : 'Offline · local changes only'}
          </span>
          {pathname !== '/app/setup' && (rules.canUndo || rules.canRedo) && (
            <div className="draft-history" role="group" aria-label="Draft history in this tab">
              <button
                type="button"
                aria-label="Undo edit"
                title="Undo the last draft edit in this tab"
                aria-disabled={!rules.canUndo}
                onClick={() => {
                  if (!rules.canUndo) return
                  rules.undoEdit()
                  showToast('Draft edit undone')
                }}
              >
                <Undo2 size={16} aria-hidden="true" />
                <span>Undo</span>
              </button>
              <button
                type="button"
                aria-label="Redo edit"
                title="Redo the last undone edit in this tab"
                aria-disabled={!rules.canRedo}
                onClick={() => {
                  if (!rules.canRedo) return
                  rules.redoEdit()
                  showToast('Draft edit restored')
                }}
              >
                <Redo2 size={16} aria-hidden="true" />
                <span>Redo</span>
              </button>
            </div>
          )}
        </div>
        {(rules.draftStatus === 'conflict' || rules.draftStatus === 'unavailable') && (
          <div className="draft-alert" role="alert">
            <AlertTriangle size={19} aria-hidden="true" />
            <div>
              <strong>
                {rules.draftStatus === 'conflict'
                  ? 'Another tab changed the saved draft.'
                  : 'Browser storage is unavailable.'}
              </strong>
              <p>
                Edits stay in this tab. Download a private backup in Exports before closing or
                reloading.
              </p>
              <div>
                <Link to="/app/blocklists">Open exports</Link>
                {rules.draftStatus === 'conflict' && (
                  <button
                    type="button"
                    onClick={() => {
                      if (
                        window.confirm(
                          'Discard the draft in this tab and reload the saved version?',
                        )
                      )
                        location.reload()
                    }}
                  >
                    Reload saved draft
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
        {checkoutBanner && (
          <div
            className={`checkout-banner ${checkoutBanner === 'cancelled' ? 'cancelled' : ''}`}
            role="status"
            aria-live="polite"
          >
            {checkoutBanner === 'activating' && (
              <>
                <span className="banner-spinner" aria-hidden="true" />
                Confirming your purchase and lifetime license…
              </>
            )}
            {checkoutBanner === 'active' && (
              <>
                <CheckCircle2 size={18} />
                Lifetime access active. Download rules for every device you own.
              </>
            )}
            {checkoutBanner === 'cancelled' && (
              <>
                <AlertTriangle size={18} />
                Checkout was cancelled. You can restart it when you are ready.
              </>
            )}
            {checkoutBanner === 'pending' && (
              <>
                <AlertTriangle size={18} />
                Your license is still being confirmed. Check your account or try again shortly.
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => {
                    void refreshEntitlement()
                    setCheckoutBanner('activating')
                  }}
                >
                  Check again
                </button>
              </>
            )}
          </div>
        )}
        {children}
      </section>
    </main>
  )
}
