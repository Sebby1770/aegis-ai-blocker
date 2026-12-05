import { useState } from 'react'
import {
  Apple,
  ArrowRight,
  BookOpen,
  Check,
  Download,
  ExternalLink,
  Globe,
  KeyRound,
  Monitor,
  Router,
  ShieldCheck,
  Smartphone,
  SlidersHorizontal,
} from 'lucide-react'
import { Link } from '../../components/Link'
import { MagicLinkForm } from '../../components/MagicLinkForm'
import {
  buildExport,
  buildIosProfileGuide,
  exportLabels,
  extensionForFormat,
  rulePack,
  type ExportFormat,
} from '../../lib/blocklists'
import { downloadText } from '../../lib/download'
import { useRules } from '../../lib/rules-context'
import { useSaas } from '../../lib/saas-context'
import '../install.css'

const devices = [
  {
    id: 'browser',
    label: 'Browser',
    Icon: Monitor,
    format: 'adguard' as ExportFormat,
    title: 'Keep your browser intentional.',
    detail:
      'Import filters into a compatible blocker, or install the Aegis extension for live policy controls.',
    steps: [
      'Download your AdGuard / uBlock filters.',
      'Open your blocker’s custom filters, import the file, then apply the changes.',
      'Open a domain you expect to be blocked in a new tab to verify the installation.',
    ],
    note: 'Chrome, Edge and Brave can also use the Aegis extension. Its settings are separate from this dashboard.',
  },
  {
    id: 'iphone',
    label: 'iPhone & iPad',
    Icon: Smartphone,
    format: 'plain' as ExportFormat,
    title: 'Take your boundaries with you.',
    detail:
      'Use a DNS filtering app or provider on your device. The setup notes include your selected domains and exceptions.',
    steps: [
      'Download your iOS setup notes.',
      'Add the domains and allow exceptions to your DNS filtering provider, then enable its profile on your device.',
      'Test a blocked domain on both Wi-Fi and mobile data.',
    ],
    note: 'The notes are instructions, not an installable profile. Device-wide protection requires a compatible DNS service or Apple entitlement.',
  },
  {
    id: 'router',
    label: 'Home network',
    Icon: Router,
    format: 'dnsmasq' as ExportFormat,
    title: 'Set a boundary for your network.',
    detail:
      'Use dnsmasq configuration on a compatible router. For Pi-hole or other domain-list tools, choose Plain domains in Exports.',
    steps: [
      'Download your dnsmasq configuration.',
      'Add it to your router’s dnsmasq configuration and reload the DNS service.',
      'Verify on a connected device. Check that a VPN or encrypted DNS is not bypassing your router.',
    ],
    note: 'Router rules apply only to devices using that resolver. Mobile data and alternative DNS resolvers can bypass them.',
  },
]

export function Setup() {
  const {
    session,
    configured,
    licensed,
    checkoutLoading,
    startCheckout,
    showToast,
  } = useSaas()
  const {
    activeDomains,
    activeAllowed,
    activePolicyId,
    enabledCategories,
    strictMode,
  } = useRules()
  const [deviceId, setDeviceId] = useState('browser')
  const device = devices.find((entry) => entry.id === deviceId) ?? devices[0]!
  const policy = rulePack.policies.find((entry) => entry.id === activePolicyId)
  const categoryCount = Object.values(enabledCategories).filter(Boolean).length

  function downloadForDevice() {
    if (!licensed) {
      void startCheckout()
      return
    }
    const isIos = device.id === 'iphone'
    downloadText(
      isIos
        ? 'aegis-ios-setup-notes.txt'
        : `aegis-ai-blocker-${device.format}.${extensionForFormat(device.format)}`,
      isIos
        ? buildIosProfileGuide(activeDomains, activeAllowed)
        : buildExport(device.format, activeDomains, activeAllowed),
    )
    showToast(
      isIos
        ? 'Setup notes downloaded — follow the installation steps.'
        : 'Rules downloaded — import them into your blocker to apply.',
    )
  }

  return (
    <>
      <header className="topbar overview-heading">
        <div>
          <p className="eyebrow">YOUR PERSONAL WORKSPACE</p>
          <h1>
            A little less AI.
            <br />A little more intention.
          </h1>
          <p className="topbar-copy">
            Choose your boundaries. Set them up where you browse.
          </p>
        </div>
        <Link to="/app/protection" className="secondary-button">
          <SlidersHorizontal size={16} />
          Edit your policy
        </Link>
      </header>

      <section className="overview-policy" aria-label="Current policy summary">
        <div className="overview-policy-copy">
          <span className="workspace-tag">
            <span />
            CONFIGURATION READY
          </span>
          <h2>{policy?.name ?? 'Your custom policy'}</h2>
          <p>
            {policy?.tagline ??
              'A personal combination of categories and exceptions.'}
          </p>
          <Link to="/app/protection">
            Review what gets blocked <ArrowRight size={16} />
          </Link>
        </div>
        <dl className="overview-stats">
          <div>
            <dt>Domains in your rules</dt>
            <dd>{activeDomains.length}</dd>
          </div>
          <div>
            <dt>Categories selected</dt>
            <dd>
              {categoryCount}
              <small> / {rulePack.categories.length}</small>
            </dd>
          </div>
          <div>
            <dt>Allow exceptions</dt>
            <dd>{activeAllowed.length}</dd>
          </div>
        </dl>
        <p className="overview-policy-note">
          <ShieldCheck size={15} />
          {strictMode
            ? 'Strict mode included.'
            : 'Shared-platform strict rules excluded.'}{' '}
          This dashboard configures rules; install them to enforce your policy.
        </p>
      </section>

      <section className="setup-app-first" aria-label="Install Aegis">
        <div>
          <p className="eyebrow">THE EVERYDAY WAY TO USE AEGIS</p>
          <h2>Your boundaries. One app.</h2>
          <p>
            Install Aegis, choose a policy, and turn protection on with a
            button. The app handles your rules after you approve the system
            permission prompt.
          </p>
          <div className="setup-app-platforms">
            <span>
              <Apple size={14} />
              Mac
            </span>
            <span>
              <Monitor size={14} />
              Windows
            </span>
            <span>
              <Globe size={14} />
              Browser extension
            </span>
          </div>
        </div>
        <Link to="/install" className="primary-button">
          Get the app <ArrowRight size={17} />
        </Link>
      </section>

      <details className="setup-advanced">
        <summary>
          Advanced setup
          <span>Manual imports for existing blockers, phones, and routers</span>
        </summary>
        <div className="overview-section-heading">
          <div>
            <p className="eyebrow">USE YOUR EXISTING TOOLS</p>
            <h2>Export a policy for another blocker.</h2>
          </div>
        </div>
        <section className="setup-workflow" aria-label="Setup workflow">
          <div className="setup-instructions">
            <div className="setup-step-label">
              <span>01</span>
              <div>
                <h3>Choose where to start</h3>
                <p>One policy. A format for every environment.</p>
              </div>
            </div>
            <div
              className="setup-device-picker"
              role="group"
              aria-label="Device type"
            >
              {devices.map(({ id, label, Icon }) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={deviceId === id}
                  onClick={() => setDeviceId(id)}
                >
                  <Icon size={20} />
                  <span>{label}</span>
                  {deviceId === id && <Check size={14} />}
                </button>
              ))}
            </div>
            <div className="setup-device-guide" aria-live="polite">
              <h3>{device.title}</h3>
              <p>{device.detail}</p>
              <ol>
                {device.steps.map((step) => (
                  <li key={step}>{step}</li>
                ))}
              </ol>
              <div className="setup-scope-note">
                <BookOpen size={17} />
                <p>{device.note}</p>
              </div>
            </div>
            {device.id === 'browser' && (
              <a
                className="setup-extension-link"
                href="https://github.com/Sebby1770/aegis-ai-blocker/tree/main/extension"
                target="_blank"
                rel="noreferrer"
              >
                Aegis extension installation guide <ExternalLink size={14} />
              </a>
            )}
          </div>
          <aside
            className="setup-download-card"
            aria-label="Prepare your download"
          >
            <span className="setup-step-number">02 / PREPARE YOUR RULES</span>
            <div className="setup-download-icon">
              <Download size={26} />
            </div>
            <h3>
              {device.id === 'iphone'
                ? 'iOS setup notes'
                : exportLabels[device.format]}
            </h3>
            <p>
              {activeDomains.length} domains · {activeAllowed.length} allow
              exceptions
            </p>
            <div className="setup-file-line">
              <span>Policy</span>
              <strong>{policy?.name ?? 'Custom'}</strong>
            </div>
            <div className="setup-file-line">
              <span>Rule pack</span>
              <strong>v{rulePack.version}</strong>
            </div>
            <button
              type="button"
              className="primary-button"
              disabled={checkoutLoading}
              onClick={downloadForDevice}
            >
              {licensed ? <Download size={16} /> : <KeyRound size={16} />}
              {licensed
                ? 'Download for this device'
                : checkoutLoading
                  ? 'Opening checkout…'
                  : 'Unlock downloads'}
            </button>
            <p className="setup-download-note">
              {licensed
                ? 'After editing your policy, download and apply the updated rules again.'
                : 'Explore and configure freely. A lifetime license unlocks rule downloads.'}
            </p>
            <Link to="/app/blocklists" className="setup-text-link">
              All formats & exceptions <ArrowRight size={14} />
            </Link>
          </aside>
        </section>
      </details>

      <section className="setup-account-panel" aria-label="Account and license">
        <div>
          <p className="eyebrow">YOUR ACCOUNT</p>
          <h2>
            {licensed
              ? 'Lifetime access is yours.'
              : session
                ? 'Your workspace is ready.'
                : 'Keep your license in one place.'}
          </h2>
          <p>
            {licensed
              ? 'Your license has been verified by the server. Your policy settings are saved in this browser.'
              : 'Your policy stays in this browser. Sign in to buy or access your lifetime license.'}
          </p>
        </div>
        {!session && configured ? (
          <MagicLinkForm />
        ) : (
          <Link to="/app/account" className="secondary-button">
            {licensed || session ? 'Manage account' : 'Account & sign-in'}
            <ArrowRight size={16} />
          </Link>
        )}
      </section>
    </>
  )
}
