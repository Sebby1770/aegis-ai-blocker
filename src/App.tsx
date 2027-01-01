import { lazy, Suspense, useEffect } from 'react'
import { RouteBoundary } from './components/RouteBoundary'
import './App.css'
import {useReducer} from 'react'
import {WeekContext} from './lib/week-context'
import {weekEdit,initialHistory} from './lib/week'
import { Footer } from './components/Footer'
import { SiteChrome } from './components/SiteChrome'
import { useScrollReveal } from './components/motion/useScrollReveal'
import { RulesProvider } from './lib/rules'
import { SaasProvider } from './lib/saas'
import { useSaas } from './lib/saas-context'
import { Landing } from './pages/Landing'
import { NotFound } from './pages/NotFound'
import { dashboardRoutes } from './dashboard-routes'
import { useRoute } from './router'

const DashboardShell = lazy(() => import('./components/DashboardShell').then((m)=>({default:m.DashboardShell})))
const Catalog = lazy(() => import('./pages/Catalog').then((module) => ({ default: module.Catalog })))
const Changelog = lazy(() => import('./pages/Changelog').then((module) => ({ default: module.Changelog })))
const Faq = lazy(() => import('./pages/Faq').then((module) => ({ default: module.Faq })))
const Features = lazy(() => import('./pages/Features').then((module) => ({ default: module.Features })))
const Privacy = lazy(() => import('./pages/Legal').then((module) => ({ default: module.Privacy })))
const Refunds = lazy(() => import('./pages/Legal').then((module) => ({ default: module.Refunds })))
const Terms = lazy(() => import('./pages/Legal').then((module) => ({ default: module.Terms })))
const Philosophy = lazy(() => import('./pages/Philosophy').then((module) => ({ default: module.Philosophy })))
const Pricing = lazy(() => import('./pages/Pricing').then((module) => ({ default: module.Pricing })))
const SecurityPolicy = lazy(() => import('./pages/SecurityPolicy').then((module) => ({ default: module.SecurityPolicy })))
const Support = lazy(() => import('./pages/Support').then((module) => ({ default: module.Support })))

const Install = lazy(() => import('./pages/Install').then((module) => ({ default: module.Install })))

const pageTitles: Record<string, string> = {
  '/install': 'Get the app — Aegis AI Blocker',
  '/': 'Aegis — Decide where AI is allowed in your life',
  '/philosophy': 'Philosophy — Aegis AI Blocker',
  '/catalog': 'Catalog — Aegis AI Blocker',
  '/features': 'Features — Aegis AI Blocker',
  '/pricing': 'Pricing — Aegis AI Blocker',
  '/faq': 'FAQ — Aegis AI Blocker',
  '/app': 'Overview — Aegis AI Blocker',
  '/app/time': 'Time finder — Aegis AI Blocker',
  '/app/spaces': 'Spaces — Aegis AI Blocker',
  '/app/week': 'Week planner — Aegis AI Blocker',
  '/app/lab': 'Policy lab — Aegis AI Blocker',
  '/app/devices': 'Device center — Aegis AI Blocker',
  '/app/planner': 'Policy planner — Aegis AI Blocker',
  '/app/setup': 'Guided setup — Aegis AI Blocker',
  '/app/impact': 'Impact review — Aegis AI Blocker',
  '/app/protection': 'Protection — Aegis AI Blocker',
  '/app/blocklists': 'Blocklists — Aegis AI Blocker',
  '/app/library': 'Saved policies — Aegis AI Blocker',
  '/app/pilot': 'Browser pilot — Aegis AI Blocker',
  '/app/account': 'Account — Aegis AI Blocker',
  '/privacy': 'Privacy Policy — Aegis AI Blocker',
  '/terms': 'Terms of Service — Aegis AI Blocker',
  '/refunds': 'Refund Policy — Aegis AI Blocker',
  '/support': 'Support — Aegis AI Blocker',
  '/changelog': 'Changelog — Aegis AI Blocker',
  '/security': 'Security — Aegis AI Blocker',
}

const pageDescriptions: Record<string, string> = {
  '/':
    'Aegis is a policy engine for AI exposure: choose a value — Focus, Child-safe, School exam, Workplace — and it becomes ready-to-use rules for every device. One payment, lifetime access, no tracking.',
  '/philosophy':
    'Aegis is about intentional digital boundaries — choosing, maintaining, and enforcing where AI tools are allowed in your digital life.',
  '/catalog':
    'Every AI service Aegis tracks, with last-verified dates, breakage-risk labels, and the domains behind each rule. No black box.',
  '/features':
    'Category toggles, strict mode, a live domain tester, and five export formats: AdGuard/uBlock, hosts file, dnsmasq, plain domains, and Safari content blocker.',
  '/pricing':
    'One payment, lifetime access to every AI blocklist format and every future rule pack update. 14-day refund policy, payments by Stripe.',
  '/faq':
    'Honest answers about what Aegis blocks, which devices it works on, refunds, and the data we do and do not collect.',
  '/privacy': 'What Aegis collects (account email, license records) and what it never collects (your browsing).',
  '/terms': 'The terms that govern Aegis AI Blocker accounts and lifetime licenses.',
  '/refunds': 'Request a refund within 14 days of purchase — refunds deactivate the license automatically.',
  '/support': 'Get help with sign-in, licenses, and exports — or request a new AI service for the rule pack.',
  '/changelog': 'Every Aegis product and rule pack release, newest first.',
  '/security': 'How to report a vulnerability privately, and the security controls Aegis runs in production.',
}

const dashboardPages = Object.fromEntries(
  Object.entries(dashboardRoutes).map(([path, load]) => [path, lazy(load)]),
)

// Run the observer after the lazy page has committed, including on a direct visit.
function PageContent({ route, children }: { route: string; children: React.ReactNode }) {
  useScrollReveal(route)
  return <div className="page-content">{children}</div>
}

function PageLoading() {
  return (
    <div className="page-placeholder" role="status">
      <span className="sr-only">Loading page…</span>
      <div /><div /><div />
    </div>
  )
}

function Routes() {
  const week = useReducer(weekEdit,undefined,initialHistory)
  const { pathname, reviewHost } = useRoute()
  const { toast } = useSaas()
  const route = pathname.replace(/\/$/, '') || '/'
  const isDashboard = route === '/app' || route.startsWith('/app/')

  useEffect(() => {
    document.title = pageTitles[route] ?? 'Aegis AI Blocker'

    const description = pageDescriptions[route] ?? 'Configure your AI blocking policy, review domain coverage, and prepare rules for your devices with Aegis.'
    const meta = document.querySelector('meta[name="description"]')

    if (description && meta) {
      meta.setAttribute('content', description)
    }
  }, [route])

  let page: React.ReactNode

  if (isDashboard) {
    const DashboardPage = dashboardPages[route] ?? NotFound

    page = <DashboardPage key={reviewHost} initialHost={reviewHost} />
  } else {
    switch (route) {
      case '/':
        page = <Landing />
        break
      case '/install':
        page = <Install />
        break
      case '/philosophy':
        page = <Philosophy />
        break
      case '/catalog':
        page = <Catalog />
        break
      case '/features':
        page = <Features />
        break
      case '/pricing':
        page = <Pricing />
        break
      case '/faq':
        page = <Faq />
        break
      case '/privacy':
        page = <Privacy />
        break
      case '/terms':
        page = <Terms />
        break
      case '/refunds':
        page = <Refunds />
        break
      case '/support':
        page = <Support />
        break
      case '/changelog':
        page = <Changelog />
        break
      case '/security':
        page = <SecurityPolicy />
        break
      default:
        page = <NotFound />
    }
  }

  const content = (
    <RouteBoundary key={route}>
      <Suspense fallback={<PageLoading />}>
        <PageContent route={route}>{page}</PageContent>
      </Suspense>
    </RouteBoundary>
  )

  return (
    <>
      {isDashboard ? (
        <RouteBoundary key="dashboard"><Suspense fallback={<PageLoading />}><WeekContext.Provider value={week}><DashboardShell>{content}</DashboardShell></WeekContext.Provider></Suspense></RouteBoundary>
      ) : (
        <><SiteChrome />{content}<Footer /></>
      )}
      <div className={`toast ${toast ? 'show' : ''}`} role="status" aria-live="polite">
        {toast}
      </div>
    </>
  )
}

function App() {
  return (
    <SaasProvider>
      <RulesProvider>
        <Routes />
      </RulesProvider>
    </SaasProvider>
  )
}

export default App
