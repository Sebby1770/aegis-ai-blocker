import { useMemo, useRef, useState } from 'react'
import {
  ArrowRight,
  ArrowUpRight,
  Check,
  ChevronDown,
  CircleHelp,
  Download,
  Globe,
  Laptop,
  LockKeyhole,
  Minus,
  Router,
  Search,
  ShieldCheck,
  ShieldOff,
  X,
} from 'lucide-react'
import {
  getActiveDomains,
  getActiveServices,
  isDomainBlocked,
  rulePack,
  canonicalHost,
} from '../lib/blocklists'
import { desktopDomains } from '../desktop/desktop-rules'
import { serviceCount, strictDomainCount } from '../lib/marketing'
import { policies, settingsForPolicy } from '../lib/policies'
import { useRules } from '../lib/rules-context'
import { priceDisplay, useSaas } from '../lib/saas-context'
import { Link } from '../components/Link'
import { MarketingHeader } from '../components/MarketingHeader'
import { navigate } from '../router'
import valley from './forest-valley.webp'
import { clockLabel, weekdays } from '../../extension/schedule.js'
import { createWeek, dayOrder, dayTrace, examples as weekExamples } from '../lib/week'
import { defaultSettings } from '../lib/rules-storage'
import './landing.css'

const examples = [
  { label: 'ChatGPT', domain: 'chatgpt.com' },
  { label: 'GitHub Copilot', domain: 'api.githubcopilot.com' },
  { label: 'OpenAI API', domain: 'api.openai.com' },
]

const platforms = [
  {
    title: 'Mac & Windows',
    Icon: Laptop,
    body: 'Check which rule affects each site. Compare your draft, the installed list and other entries on your computer before reviewing a fix.',
    detail: 'Turn protection off before uninstalling. A VPN or custom DNS can bypass these rules.',
    link: 'See desktop previews',
    to: '/install',
  },
  {
    title: 'Chrome, Edge & Brave',
    Icon: Globe,
    body: 'Build a week with up to eight windows. Save a focus routine, start a session or allow one site briefly.',
    detail: 'The extension has its own settings. Custom blocks stay on during a pause.',
    link: 'See browser setup',
    to: '/install?platform=browser',
  },
  {
    title: 'Safari & home networks',
    Icon: Router,
    body: 'Select one or more compatible formats for your Safari blocker, DNS filter or router. Aegis verifies the ZIP before saving it.',
    detail:
      'Downloads require a lifetime license. Your network rules apply to devices using that DNS resolver.',
    link: 'Explore rule downloads',
    to: '/app/blocklists',
  },
]

function PolicyPreview() {
  const [policyId, setPolicyId] = useState('focus')
  const [domainInput, setDomainInput] = useState('api.openai.com')
  const input = useRef<HTMLInputElement>(null)
  const { applyPolicy } = useRules()
  const policy = policies.find((entry) => entry.id === policyId) ?? policies[0]!
  const { domains, services } = useMemo(() => {
    const { enabledCategories, strictMode } = settingsForPolicy(policy, 'adguard')
    return {
      domains: getActiveDomains(enabledCategories, strictMode),
      services: getActiveServices(enabledCategories, strictMode),
    }
  }, [policy])
  const domain = canonicalHost(domainInput)
  const desktop = useMemo(() => desktopDomains(settingsForPolicy(policy, 'hosts')), [policy])
  const result = domain ? isDomainBlocked(domain, domains) : null
  const ResultIcon = !result ? CircleHelp : result.blocked ? ShieldCheck : ShieldOff

  function usePolicy() {
    applyPolicy(policy.id)
    navigate('/app/impact', domain ?? '')
  }

  return (
    <section
      id="how-it-works"
      className="home-preview home-wrap"
      aria-label="Interactive policy preview"
    >
      <div className="home-preview-intro">
        <p className="home-label">Policy preview</p>
        <h2>What would Aegis block?</h2>
        <p>
          Try a preset and check a website. This preview runs in your browser. Blocking starts when
          you turn it on in the app.
        </p>
        <label className="home-preset">
          <span>Choose a preset</span>
          <select
            id="home-policy"
            value={policy.id}
            onChange={(event) => setPolicyId(event.target.value)}
          >
            {policies.map((entry) => (
              <option key={entry.id} value={entry.id}>
                {entry.name}
              </option>
            ))}
          </select>
          <ChevronDown size={18} aria-hidden />
        </label>
        <div className="home-preset-details" aria-live="polite" aria-atomic="true">
          <p>
            {services.length} services · {domains.length} domains · Strict mode{' '}
            {policy.strict ? 'on' : 'off'}
          </p>
          <ul aria-label="Selected categories">
            {rulePack.categories.map((category) => {
              const selected = policy.block.includes(category.id)
              const Icon = selected ? Check : Minus
              return (
                <li key={category.id} data-selected={selected}>
                  <Icon size={15} aria-hidden />
                  <span className="sr-only">{selected ? 'Selected' : 'Off'} </span>
                  {category.name}
                </li>
              )
            })}
          </ul>
        </div>
      </div>
      <div className="home-checker">
        <label htmlFor="home-domain">Check a website</label>
        <div className="home-search">
          <Search size={18} aria-hidden />
          <input
            id="home-domain"
            ref={input}
            value={domainInput}
            onChange={(event) => setDomainInput(event.target.value)}
            placeholder="Enter a domain or URL"
            spellCheck={false}
            autoComplete="off"
            autoCapitalize="none"
            maxLength={2048}
            aria-describedby="home-domain-result"
          />
          {domainInput && (
            <button
              type="button"
              aria-label="Clear website"
              onClick={() => {
                input.current?.focus()
                setDomainInput('')
              }}
            >
              <X size={16} />
            </button>
          )}
        </div>
        <div className="home-examples" aria-label="Example websites">
          {examples.map((example) => (
            <button
              type="button"
              key={example.domain}
              aria-pressed={domainInput === example.domain}
              onClick={() => setDomainInput(example.domain)}
            >
              {example.label}
            </button>
          ))}
        </div>
        <div
          id="home-domain-result"
          role="status"
          aria-atomic="true"
          data-blocked={result?.blocked}
        >
          <ResultIcon size={23} aria-hidden />
          <div>
            <strong>
              {result
                ? result.blocked
                  ? 'Browser would block'
                  : 'No browser block'
                : domainInput.trim()
                  ? 'Enter a valid website'
                  : 'Enter a website to check'}
            </strong>
            <p>
              {result
                ? result.blocked
                  ? `Matched ${result.matchedDomain} under ${policy.name}.`
                  : `${policy.name} has no rule covering ${domain}. You can add one in the dashboard.`
                : 'Try a domain like chatgpt.com or paste a URL.'}
            </p>
            {domain && (
              <p>
                Desktop · {desktop.includes(domain) ? 'Exact block entry' : 'No exact entry'} for{' '}
                {domain}
              </p>
            )}
          </div>
        </div>
        <button className="home-button" type="button" onClick={usePolicy}>
          Review this policy <ArrowRight size={17} aria-hidden />
        </button>
        <p className="home-note">Replaces your dashboard preset and keeps your exceptions.</p>
      </div>
    </section>
  )
}

function DayPreview() {
  const [weekDay, setDay] = useState(1)
  const [clock, setClock] = useState(600)
  const plan = useMemo(() => createWeek(weekExamples['Work week']), [])
  const { index, until } = dayTrace(plan, weekDay, clock)
  const slot = plan.windows[index]
  const policy = policies.find((p) => p.id === slot?.policyId)
  const base = policy ? settingsForPolicy(policy, 'hosts') : defaultSettings()
  const blocks = getActiveDomains(base.enabledCategories, base.strictMode)
  const apps = ['ChatGPT', 'Cursor', 'Midjourney']
  const hosts = ['chatgpt.com', 'cursor.com', 'midjourney.com']
  return (
    <section className="home-day home-wrap" aria-label="Example browser schedule">
      <div>
        <p className="home-label">Spaces &amp; weekly schedules</p>
        <h2>Give each tool its own hours.</h2>
        <p>
          Try Monday morning, then Saturday. Need an uninterrupted hour with Cursor available
          and ChatGPT blocked? Time finder checks all seven days and shows where it fits.
        </p>
        <div>
          <Link to="/app/time" className="home-button">
            Find a time <ArrowRight size={16} />
          </Link>
          <Link className="home-try" to="/app/week">Plan your week <ArrowRight size={16} /></Link>
          <Link className="home-try" to="/app/spaces">Compare spaces <ArrowRight size={16} /></Link>
          {import.meta.env.PROD && (
            <a className="home-try" href="/Aegis-Planner.html" download="Aegis-Planner.html">
              <Download size={16} />
              Get the offline app
            </a>
          )}
        </div>
      </div>
      <div className="home-clock">
        <div role="group" aria-label="Example day">
          {dayOrder.map((d) => (
            <button
              key={d}
              onClick={() => setDay(d)}
              aria-label={weekdays[d]}
              aria-pressed={weekDay === d}
            >
              {weekdays[d].slice(0, 2)}
            </button>
          ))}
        </div>
        <div className="home-instant" aria-live="polite">
          <span>{clockLabel(clock)}</span>
          <div>
            <b>{policy?.name ?? 'Normal hours'}</b>
            <small>Until {until}</small>
          </div>
        </div>
        <input
          aria-label="Example time"
          type="range"
          min={0}
          max={1439}
          value={clock}
          aria-valuetext={clockLabel(clock)}
          onChange={(e) => setClock(Number(e.target.value))}
        />
        <div className="home-scale" aria-hidden="true">
          {['00', '06', '12', '18', '24'].map((t) => (
            <span key={t}>{t}</span>
          ))}
        </div>
        <div className="home-verdicts">
          {apps.map((app, i) => {
            const blocked = isDomainBlocked(hosts[i], blocks).blocked
            return (
              <div key={app}>
                <span>{app}</span>
                <strong data-blocked={blocked}>
                  {blocked ? <ShieldCheck size={14} /> : <Check size={14} />}
                  {blocked ? 'Blocked' : 'Allowed'}
                </strong>
              </div>
            )
          })}
        </div>
        <p>Example only · Uses the Work week template and default rules.</p>
      </div>
    </section>
  )
}

export function Landing() {
  const { licensed, checkoutLoading, session, startCheckout } = useSaas()

  function buyNow() {
    if (!session || licensed) {
      navigate('/app')
      return
    }
    void startCheckout()
  }

  return (
    <div className="aegis-home">
      <MarketingHeader />
      <main>
        <section className="home-hero" aria-labelledby="home-title">
          <img
            className="home-landscape"
            src={valley}
            width="1860"
            height="846"
            fetchPriority="high"
            alt=""
          />
          <div className="home-wrap">
            <div className="home-hero-copy">
              <h1 id="home-title">
                Your attention.
                <br />
                <em>Your rules.</em>
              </h1>
              <p>
                Choose which AI chatbots, search tools and generators to block on your Mac, Windows
                PC or browser.
              </p>
              <div className="home-actions">
                <Link to="/install" className="home-button">
                  <Download size={18} aria-hidden /> Get the app
                </Link>
                <Link className="home-try" to="/app/setup">
                  Guided setup <ArrowRight size={17} aria-hidden />
                </Link>
              </div>
            </div>
          </div>
        </section>

        <section className="home-coverage" aria-label="Rule pack facts">
          <div className="home-wrap">
            <Link to="/catalog">
              <strong>{serviceCount}</strong> AI services <ArrowUpRight size={15} aria-hidden />
            </Link>
            <span>
              <strong>{strictDomainCount}</strong> tracked domains
            </span>
            <span>
              <strong>{policies.length}</strong> policy presets
            </span>
            <Link to="/privacy">
              <LockKeyhole size={20} aria-hidden /> No browsing history collected{' '}
              <ArrowUpRight size={15} aria-hidden />
            </Link>
          </div>
        </section>

        <PolicyPreview />
        <DayPreview />

        <section className="home-platforms home-wrap" aria-labelledby="home-platforms-title">
          <div>
            <p className="home-label">Installation</p>
            <h2 id="home-platforms-title">Where do you want to block AI?</h2>
            <Link className="home-inline" to="/app/devices">
              Check installed rules in Device center <ArrowRight size={16} aria-hidden />
            </Link>
          </div>
          <div className="home-choices">
            {platforms.map(({ title, body, detail, link, to, Icon }, index) => (
              <details key={title} name="platform" open={index === 0}>
                <summary>
                  <Icon size={23} aria-hidden />
                  {title}
                  <ChevronDown size={18} aria-hidden />
                </summary>
                <div>
                  <p>{body}</p>
                  <p>{detail}</p>
                  <Link className="home-inline" to={to}>
                    {link} <ArrowRight size={16} aria-hidden />
                  </Link>
                </div>
              </details>
            ))}
          </div>
        </section>

        <section className="home-license" aria-labelledby="home-license-title">
          <div className="home-wrap">
            <div>
              <p className="home-label">For your existing blocker</p>
              <h2 id="home-license-title">Lifetime rule downloads</h2>
              <p>
                Get all five export formats and future rule pack updates for a single payment of{' '}
                {priceDisplay}.
              </p>
            </div>
            <div className="home-license-actions">
              <button
                className="home-button"
                type="button"
                onClick={buyNow}
                disabled={checkoutLoading}
              >
                {licensed
                  ? 'Open your dashboard'
                  : checkoutLoading
                    ? 'Starting…'
                    : session
                      ? 'Get lifetime access'
                      : 'Sign in to buy'}{' '}
                <ArrowRight size={17} aria-hidden />
              </button>
              <Link to="/pricing" className="home-inline">
                What’s included <ArrowUpRight size={15} aria-hidden />
              </Link>
            </div>
          </div>
        </section>
      </main>
    </div>
  )
}
