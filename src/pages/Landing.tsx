import { useMemo, useState } from 'react'
import {
  ArrowDown,
  ArrowRight,
  Check,
  ChevronRight,
  CircleHelp,
  Code2,
  Download,
  Eye,
  Fingerprint,
  LockKeyhole,
  Monitor,
  Router,
  Search,
  Shield,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
} from 'lucide-react'
import { getActiveDomains, getActiveServices, isDomainBlocked, rulePack, toValidDomain } from '../lib/blocklists'
import { serviceCount, strictDomainCount } from '../lib/marketing'
import { policies, settingsForPolicy } from '../lib/policies'
import { useRules } from '../lib/rules-context'
import { priceDisplay, useSaas } from '../lib/saas-context'
import { Link } from '../components/Link'
import { MarketingHeader } from '../components/MarketingHeader'
import { navigate } from '../router'
import './landing.css'

const examples = [
  { label: 'ChatGPT', domain: 'chatgpt.com' },
  { label: 'GitHub Copilot', domain: 'api.githubcopilot.com' },
  { label: 'OpenAI API', domain: 'api.openai.com' },
]

function PolicyPreview() {
  const [policyId, setPolicyId] = useState('focus')
  const [domainInput, setDomainInput] = useState('chatgpt.com')
  const { applyPolicy } = useRules()
  const policy = policies.find((entry) => entry.id === policyId) ?? policies[0]!
  const settings = useMemo(() => settingsForPolicy(policy, 'adguard'), [policy])
  const domains = useMemo(
    () => getActiveDomains(settings.enabledCategories, settings.strictMode),
    [settings],
  )
  const services = useMemo(
    () => getActiveServices(settings.enabledCategories, settings.strictMode),
    [settings],
  )
  const normalizedDomain = toValidDomain(domainInput)
  const result = normalizedDomain ? isDomainBlocked(normalizedDomain, domains) : null

  const usePolicy = () => {
    applyPolicy(policy.id)
    navigate('/app/protection')
  }

  return (
    <section className="home-preview" aria-label="Interactive policy preview">
      <div className="home-preview-heading">
        <span><ShieldCheck size={17} /> Your policy, at a glance</span>
        <span className="home-preview-tag">Interactive preview</span>
      </div>
      <div className="home-preview-body">
        <div className="home-preview-selector">
          <label htmlFor="home-policy">Choose a starting point</label>
          <select id="home-policy" value={policy.id} onChange={(event) => setPolicyId(event.target.value)}>
            {policies.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
          </select>
        </div>
        <div className="home-preview-totals" aria-live="polite" aria-atomic="true">
          <div><strong>{domains.length}</strong><span>domain rules</span></div>
          <div><strong>{services.length}</strong><span>services selected</span></div>
          <div><strong>{policy.strict ? 'On' : 'Off'}</strong><span>strict mode</span></div>
        </div>
        <div className="home-preview-categories" aria-label="Categories selected by this policy">
          {rulePack.categories.map((category) => {
            const selected = Boolean(settings.enabledCategories[category.id])
            const count = services.filter((service) => service.category.id === category.id).length
            return (
              <div className="home-preview-category" key={category.id}>
                <span className={`home-category-check ${selected ? 'selected' : ''}`} aria-hidden="true">
                  {selected ? <Check size={12} strokeWidth={3} /> : <span />}
                </span>
                <span>{category.name}</span>
                <span>{selected ? `${count} services selected` : 'Category off'}</span>
              </div>
            )
          })}
        </div>
        <div className="home-domain-check">
          <label htmlFor="home-domain">Would this domain be blocked?</label>
          <div className="home-domain-input">
            <Search size={16} aria-hidden="true" />
            <input
              id="home-domain"
              value={domainInput}
              onChange={(event) => setDomainInput(event.target.value)}
              placeholder="Enter a domain or URL"
              spellCheck={false}
              autoComplete="off"
              autoCapitalize="none"
              aria-describedby="home-domain-result"
            />
          </div>
          <div className="home-domain-examples" aria-label="Example domains">
            <span>Try:</span>
            {examples.map((example) => (
              <button type="button" key={example.domain} onClick={() => setDomainInput(example.domain)}>
                {example.label}
              </button>
            ))}
          </div>
          <div
            id="home-domain-result"
            className={`home-domain-result ${result?.blocked ? 'matches' : ''}`}
            role="status"
            aria-live="polite"
            aria-atomic="true"
          >
            {result?.blocked ? <Shield size={17} /> : <CircleHelp size={17} />}
            <div>
              <strong>{result ? result.blocked ? 'Matches a block rule' : 'No matching block rule' : domainInput.trim() ? 'Enter a valid domain or URL' : 'Check a domain to see its result'}</strong>
              <span>{result ? result.blocked ? `Matched ${result.matchedDomain} · ${policy.name}` : 'This preset does not cover this domain. Add your own rules in the dashboard.' : 'For example: chatgpt.com or https://chatgpt.com/'}</span>
            </div>
          </div>
        </div>
        <button className="home-preview-action" type="button" onClick={usePolicy}>
          Customize this policy <ArrowRight size={16} />
        </button>
        <p className="home-preview-note">Local preview only. Install rules to enforce them. Existing dashboard exceptions are kept when you customize.</p>
      </div>
    </section>
  )
}

export function Landing() {
  const { licensed, checkoutLoading, session, startCheckout } = useSaas()

  const buyNow = () => {
    if (!session || licensed) {
      navigate('/app')
      return
    }
    void startCheckout()
  }

  return (
    <div className="landing aegis-home">
      <MarketingHeader />
      <main>
        <section className="home-hero" aria-labelledby="home-title">
          <div className="home-hero-copy">
            <p className="home-kicker"><span /> A quieter internet starts here</p>
            <h1 id="home-title">Your attention.<br /><span>Your rules.</span></h1>
            <p className="home-hero-description">Choose where AI belongs in your day. Build a clear boundary around chatbots, coding assistants, and generative tools — on your terms.</p>
            <div className="home-hero-actions">
              <Link to="/install" className="home-button home-button-primary">Get the app <ArrowRight size={18} /></Link>
              <a className="home-text-link" href="#how-it-works">See how it works <ArrowDown size={16} /></a>
            </div>
            <p className="home-hero-caption">Explore without an account. Lifetime downloads from {priceDisplay}.</p>
            <div className="home-hero-promises">
              <span><Fingerprint size={16} /> No browsing history collected</span>
              <span><Eye size={16} /> Every rule is inspectable</span>
            </div>
            <div className="home-hero-aside">
              <span className="home-aside-line" />
              <p>For the work you want to do.<br />The space you want to protect.<br /><strong>The choices you want to make yourself.</strong></p>
            </div>
          </div>
          <PolicyPreview />
        </section>

        <section className="home-proof" aria-label="Rule pack facts">
          <div><strong>{serviceCount}</strong><span>services in the public catalog</span></div>
          <div><strong>{strictDomainCount}</strong><span>tracked domains in strict mode</span></div>
          <div><strong>5</strong><span>formats for your existing tools</span></div>
          <div><span className="home-proof-icon"><LockKeyhole size={24} /></span><span>Domain checks stay in your browser</span></div>
        </section>

        <section className="home-section home-workflow" id="how-it-works" aria-labelledby="home-workflow-title">
          <div className="home-section-heading">
            <div><p className="home-section-kicker">From intention to action</p><h2 id="home-workflow-title">A boundary you can<br />actually understand.</h2></div>
            <p>Aegis gives you a policy and the rules behind it. Your browser extension, DNS blocker, or router puts those rules to work.</p>
          </div>
          <div className="home-steps">
            <article>
              <div className="home-step-top"><span>01</span><SlidersHorizontal size={22} /></div>
              <h3>Make it yours</h3>
              <p>Start with Focus, Strict no-AI, or another preset. Choose categories and add exceptions for the tools you still need.</p>
              <Link to="/app/protection" className="home-inline-link">Explore the controls <ArrowRight size={15} /></Link>
            </article>
            <article>
              <div className="home-step-top"><span>02</span><Download size={22} /></div>
              <h3>Put rules in place</h3>
              <p>Choose a policy in the Aegis browser extension, or buy lifetime access to download rules for your existing blocker.</p>
              <Link to="/install" className="home-inline-link">Find your app <ArrowRight size={15} /></Link>
            </article>
            <article>
              <div className="home-step-top"><span>03</span><Search size={22} /></div>
              <h3>Check. Adjust. Carry on.</h3>
              <p>See which rule matches a domain and why. Test your installed blocker, then fine-tune anything that gets in your way.</p>
              <Link to="/catalog" className="home-inline-link">Inspect the catalog <ArrowRight size={15} /></Link>
            </article>
          </div>
        </section>

        <section className="home-devices home-section" aria-labelledby="home-devices-title">
          <div className="home-section-heading">
            <div><p className="home-section-kicker">One policy. Your environment.</p><h2 id="home-devices-title">Meet your devices<br />where they are.</h2></div>
            <p>Keep using the tools you trust. Aegis produces portable rules and makes the tradeoffs visible before you install them.</p>
          </div>
          <div className="home-device-grid">
            <article><Monitor size={25} /><h3>Your browser</h3><p>Live blocking with the Aegis Chromium extension, or filter exports for compatible blockers.</p><span>Chrome · Edge · Brave</span></article>
            <article><Smartphone size={25} /><h3>Your Apple devices</h3><p>Safari content-blocker JSON and DNS setup notes. Import rules into a compatible blocker.</p><span>Safari · Managed DNS</span></article>
            <article><Router size={25} /><h3>Your home network</h3><p>Use dnsmasq, hosts, or plain-domain exports with the format your network blocker supports.</p><span>dnsmasq · Hosts · Domain lists</span></article>
          </div>
        </section>

        <section className="home-transparency" aria-labelledby="home-transparency-title">
          <div className="home-transparency-main">
            <span className="home-transparency-icon"><Code2 size={26} /></span>
            <p className="home-section-kicker">Clarity is part of the product</p>
            <h2 id="home-transparency-title">No mystery rules.<br />No impossible promises.</h2>
            <p>The public catalog shows every service, domain, breakage risk, and recorded verification date. Know what you are choosing before it touches your network.</p>
            <Link to="/catalog" className="home-button home-button-outline">Explore all {serviceCount} services <ArrowRight size={17} /></Link>
          </div>
          <div className="home-limit-list">
            <article><Check size={18} /><div><h3>Curated coverage, clearly scoped</h3><p>Aegis blocks tracked domains. It cannot detect every AI feature or prevent access through unlisted services.</p></div></article>
            <article><Check size={18} /><div><h3>Useful warnings before breakage</h3><p>Shared domains can include non-AI features. Parent-domain rules can affect APIs even when the API category is off.</p></div></article>
            <article><Check size={18} /><div><h3>Configuration is not enforcement</h3><p>This website builds and tests policies. Blocking starts in your installed extension, compatible blocker, or DNS setup.</p></div></article>
          </div>
        </section>

        <section className="home-license" aria-labelledby="home-license-title">
          <div><p className="home-section-kicker">A deliberate choice. A single payment.</p><h2 id="home-license-title">Make a little more room<br />for yourself.</h2><p>Lifetime access to rule downloads and future rule pack updates. No recurring subscription.</p></div>
          <div className="home-license-action">
            <p><strong>{priceDisplay}</strong><span>one time</span></p>
            <button className="home-button home-button-primary" type="button" onClick={buyNow} disabled={checkoutLoading}>
              {licensed ? 'Open your dashboard' : checkoutLoading ? 'Starting…' : 'Get lifetime access'} <ArrowRight size={18} />
            </button>
            <Link to="/pricing" className="home-inline-link">Pricing and what is included <ChevronRight size={14} /></Link>
          </div>
        </section>
      </main>
    </div>
  )
}
