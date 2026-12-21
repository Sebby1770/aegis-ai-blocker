import { compileImpact } from '../../lib/impact'
import { useState } from 'react'
import {
  ArrowRight,
  BookOpen,
  Check,
  Download,
  ExternalLink,
  KeyRound,
  Monitor,
  Router,
  Smartphone,
  Route,
} from 'lucide-react'
import { AppInstall } from '../../components/AppInstall'
import { ReceiptCheck } from './ReceiptCheck'
import type { Destination } from '../../lib/guided-setup'
import { createPolicyBackup } from '../../lib/policy-backup'
import './guided-setup.css'
import { PolicyOverview } from './PolicyOverview'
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
  const { session, configured, licensed, checkoutLoading, startCheckout, showToast } = useSaas()
  const rules = useRules()
  const { activeDomains, activeAllowed, activePolicyId } = rules
  const [receiptTarget, setReceiptTarget] = useState<Destination>('browser')
  const [deviceId, setDeviceId] = useState('browser')
  const device = devices.find((entry) => entry.id === deviceId) ?? devices[0]!
  const policy = rulePack.policies.find((entry) => entry.id === activePolicyId)

  function downloadForDevice() {
    if (
      compileImpact(rules)
        .check(device.format)
        .some((c) => c.verdict !== 'pass')
    ) {
      showToast('This format cannot meet all checks. Review requirements in Exports.')
      return
    }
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
          <h1>Overview</h1>
          <p className="topbar-copy">Edit a draft here. Apply it in your browser or desktop app.</p>
        </div>
        <Link to="/app/setup" className="primary-button">
          <Route size={16} />
          Guided setup
        </Link>
      </header>

      <PolicyOverview />

      <section className="setup-app-first" aria-label="Policy lab">
        <div>
          <h2>Will your tools still work?</h2>
          <p>Compare up to 500 sites across browser, desktop and Safari. See which fixes meet your goals before changing the draft.</p>
        </div>
        <Link to="/app/lab" className="primary-button">
          Open policy lab <ArrowRight size={17} />
        </Link>
      </section>

      <section className="setup-app-first" aria-label="Install Aegis">
        <div>
          <h2>Get Aegis on your devices</h2>
          <p>
            Move a policy to the extension or desktop app with{' '}
            <Link to="/app/setup">guided setup</Link>. Review changes and compare the app’s receipt
            here.
          </p>
        </div>
        <Link to="/app/devices" className="primary-button">
          Open device center <ArrowRight size={17} />
        </Link>
      </section>

      <details className="setup-advanced">
        <summary>
          Check installed rules
          <span>Compare a receipt with the current draft</span>
        </summary>
        <div className="guide guide-verification">
          <div>
            <label className="guide-label">
              Receipt from
              <select
                value={receiptTarget}
                onChange={(e) => setReceiptTarget(e.target.value as Destination)}
              >
                <option value="browser">Browser extension</option>
                <option value="desktop">Desktop app</option>
              </select>
            </label>
            <p>
              Save a fresh receipt in the app after applying your policy. Aegis compares the rules
              locally, without uploading the file.
            </p>
          </div>
          <ReceiptCheck
            key={receiptTarget + createPolicyBackup(rules, new Date(0))}
            settings={rules}
            target={receiptTarget}
          />
        </div>
      </details>

      <AppInstall />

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
            <div className="setup-device-picker" role="group" aria-label="Device type">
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
          <aside className="setup-download-card" aria-label="Prepare your download">
            <span className="setup-step-number">02 / PREPARE YOUR RULES</span>
            <div className="setup-download-icon">
              <Download size={26} />
            </div>
            <h3>{device.id === 'iphone' ? 'iOS setup notes' : exportLabels[device.format]}</h3>
            <p>
              {activeDomains.length} domains · {activeAllowed.length} allow exceptions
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
