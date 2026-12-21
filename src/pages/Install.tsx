import { useEffect, useState } from 'react'
import {
  Apple,
  ArrowRight,
  Check,
  Copy,
  Download,
  ExternalLink,
  Globe,
  Laptop,
  LockKeyhole,
  Monitor,
  ShieldCheck,
  Smartphone,
} from 'lucide-react'
import { AppInstall } from '../components/AppInstall'
import { MarketingHeader } from '../components/MarketingHeader'
import { Link } from '../components/Link'
import './install.css'

type Platform = 'mac' | 'windows' | 'browser' | 'mobile'

// Deployment configuration is public, but it must never become a javascript:
// or local-file navigation in an installation CTA.
function downloadUrl(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim()) return null
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && !url.username && !url.password
      ? url.href
      : null
  } catch {
    return null
  }
}

const links = {
  mac: downloadUrl(import.meta.env.VITE_MAC_DOWNLOAD_URL),
  windows: downloadUrl(import.meta.env.VITE_WINDOWS_DOWNLOAD_URL),
  browser: downloadUrl(import.meta.env.VITE_EXTENSION_STORE_URL),
  extensionZip: downloadUrl(import.meta.env.VITE_EXTENSION_DOWNLOAD_URL),
  macRecovery: downloadUrl(import.meta.env.VITE_MAC_RECOVERY_URL),
  windowsRecovery: downloadUrl(import.meta.env.VITE_WINDOWS_RECOVERY_URL),
  macIntel: downloadUrl(import.meta.env.VITE_MAC_INTEL_DOWNLOAD_URL),
  macIntelRecovery: downloadUrl(import.meta.env.VITE_MAC_INTEL_RECOVERY_URL),
}
const releases = 'https://github.com/Sebby1770/aegis-ai-blocker/releases'
const sourceZip =
  'https://github.com/Sebby1770/aegis-ai-blocker/archive/refs/heads/main.zip'
const platforms = [
  {
    id: 'mac' as const,
    label: 'Mac',
    Icon: Apple,
    detail: 'Your Mac, with a little more focus.',
  },
  {
    id: 'windows' as const,
    label: 'Windows',
    Icon: Monitor,
    detail: 'A familiar app for your PC.',
  },
  {
    id: 'browser' as const,
    label: 'Browser',
    Icon: Globe,
    detail: 'A boundary just for your browser.',
  },
  {
    id: 'mobile' as const,
    label: 'Phone & tablet',
    Icon: Smartphone,
    detail: 'Plan on the go.',
  },
]
const browsers = {
  Chrome: 'chrome://extensions',
  Edge: 'edge://extensions',
  Brave: 'brave://extensions',
}

function requestedPlatform(): Platform {
  const value = new URLSearchParams(window.location.search).get('platform')
  const requested = platforms.find(({ id }) => id === value)
  if (requested) return requested.id
  if (
    /iPhone|iPad|iPod|Android/i.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  )
    return 'mobile'
  return /Windows/i.test(navigator.userAgent)
    ? 'windows'
    : /Macintosh/i.test(navigator.userAgent)
      ? 'mac'
      : 'browser'
}

export function Install() {
  const [platform, setPlatform] = useState<Platform>(requestedPlatform)
  const [browser, setBrowser] = useState<keyof typeof browsers>('Chrome')
  const [copyStatus, setCopyStatus] = useState('')
  useEffect(() => {
    function syncPlatform() {
      setPlatform(requestedPlatform())
      setCopyStatus('')
    }
    window.addEventListener('popstate', syncPlatform)
    return () => window.removeEventListener('popstate', syncPlatform)
  }, [])
  const selected = platforms.find((entry) => entry.id === platform)!
  const isMobile = platform === 'mobile'
  const configuredUrl = isMobile ? null : links[platform]
  const recovery =
    platform === 'windows' ? links.windowsRecovery : links.macRecovery
  const isBrowser = platform === 'browser'
  const hasStore = isBrowser && Boolean(configuredUrl)
  const Icon = selected.Icon
  const steps =
    platform === 'mac'
      ? [
          {
            title: 'Open the installer',
            text: 'Download the Mac preview when available. Open the disk image and drag Aegis into Applications.',
          },
          {
            title: 'Choose your boundary',
            text: 'Open Aegis from Applications. Choose a policy and add any sites you want to keep available.',
          },
          {
            title: 'Turn on protection',
            text: 'Select Turn protection on, review the changes and approve the macOS prompt. Aegis reads the installed rules back to confirm the change.',
          },
        ]
      : platform === 'windows'
        ? [
            {
              title: 'Install like any other app',
              text: 'Download the Windows preview when available. Open the installer. Approve installation for all users and follow its setup screens.',
            },
            {
              title: 'Make it your own',
              text: 'Open Aegis from the Start menu. Choose a policy and review your allowed sites.',
            },
            {
              title: 'Turn on protection',
              text: 'Select Turn protection on, review the changes and approve the Windows prompt. Aegis checks the installed rules.',
            },
          ]
        : hasStore
          ? [
              {
                title: 'Add Aegis to your browser',
                text: 'Open the browser store listing and choose Add to browser. Confirm the browser’s installation prompt.',
              },
              {
                title: 'Pin it for easy access',
                text: 'Open your browser’s extensions menu and pin Aegis to the toolbar.',
              },
              {
                title: 'Choose your policy',
                text: 'Open Aegis, pick a policy, and check the protection status. Change exceptions or take a timed pause whenever you need.',
              },
            ]
          : [
              {
                title: 'Download and unzip',
                text: links.extensionZip
                  ? 'Download the extension ZIP below and extract it to a folder you can keep on your computer.'
                  : 'Download the project ZIP below and extract it. Open the extracted project folder and locate the folder named extension.',
              },
              {
                title: 'Load the browser preview',
                text: 'Open your browser’s extensions page, turn on Developer mode, then choose Load unpacked. Select the extension folder containing manifest.json.',
              },
              {
                title: 'Pin Aegis and choose a policy',
                text: 'Pin Aegis from the extensions menu. Open it from the toolbar, choose a policy, and check its protection status.',
              },
            ]

  const mobileSteps = [
    {
      title: 'iPhone or iPad',
      text: 'Open this page in Safari. Tap Share, choose Add to Home Screen and tap Add.',
    },
    {
      title: 'Android',
      text: 'Open this page in Chrome. Tap the three-dot menu, choose Add to Home screen, then Install or Create shortcut.',
    },
  ]

  async function copyAddress() {
    try {
      await navigator.clipboard.writeText(browsers[browser])
      setCopyStatus('Address copied. Paste it into your browser’s address bar.')
    } catch {
      setCopyStatus(
        `Copy ${browsers[browser]} from the field and paste it into your browser’s address bar.`,
      )
    }
  }

  return (
    <div className="install-page">
      <MarketingHeader />
      <main className="install-main">
        <header className="install-heading">
          <p className="install-eyebrow">A SMALL APP. A CLEAR BOUNDARY.</p>
          <h1>
            Make room for
            <br />
            <span>your own thinking.</span>
          </h1>
          <p>
            {isMobile ? (
              'Add Aegis to your home screen. Blocking requires the browser extension or desktop app on a computer.'
            ) : (
              <>
                Install Aegis, choose a policy, and turn protection on.
                <br className="install-desktop-break" /> Your everyday controls
                belong in an app. No terminal required.
              </>
            )}
          </p>
        </header>

        <div
          className="install-platforms"
          role="group"
          aria-label="Choose your platform"
        >
          {platforms.map(({ id, label, Icon: PlatformIcon }) => (
            <button
              key={id}
              type="button"
              aria-pressed={platform === id}
              onClick={() => {
                const url = new URL(window.location.href)
                url.searchParams.set('platform', id)
                window.history.replaceState(window.history.state, '', url)
                setPlatform(id)
                setCopyStatus('')
              }}
            >
              <PlatformIcon size={21} />
              <span>{label}</span>
              {platform === id && <Check size={14} />}
            </button>
          ))}
        </div>

        <section
          className="install-product"
          data-mobile={isMobile}
          aria-label={`${selected.label} installation`}
        >
          <div className="install-product-copy">
            <div className="install-app-icon">
              <ShieldCheck size={38} strokeWidth={1.6} />
            </div>
            <div className="install-product-label">
              <Icon size={15} />
              <span>
                {isBrowser
                  ? 'AEGIS BROWSER EXTENSION'
                  : `AEGIS FOR ${selected.label.toUpperCase()}`}
              </span>
            </div>
            <h2>{selected.detail}</h2>
            <p>
              {isMobile
                ? 'Compare policies and preview site rules locally. The web app cannot block sites on your phone or tablet.'
                : isBrowser
                  ? 'Set exceptions, pause protection or start a timed focus session for 25, 50 or 90 minutes. Changes apply to new requests in this browser.'
                  : 'A dedicated control panel for your policies and exceptions. Turn known-domain blocking on and off with a button and your system’s permission prompt.'}
            </p>
            {isMobile ? (
              <>
                <Link className="install-primary-button" to="/app/planner">
                  Open local planner <ArrowRight size={17} />
                </Link>
                <p className="install-preview-note">
                  The native iOS preview saves up to ten policies locally. Safari blocking requires a
                  signed build with shared storage enabled. Other apps are unaffected.
                </p>
              </>
            ) : (
              <>
                <span className="install-release-badge">
                  {hasStore ? 'Browser store installation' : 'Preview edition'}
                </span>
                <div className="install-download-actions">
                  <a
                    className="install-primary-button"
                    href={
                      configuredUrl ??
                      (isBrowser ? (links.extensionZip ?? sourceZip) : releases)
                    }
                    target="_blank"
                    rel="noreferrer"
                  >
                    {configuredUrl || isBrowser ? (
                      <Download size={17} />
                    ) : (
                      <ExternalLink size={17} />
                    )}
                    {hasStore
                      ? 'Open browser store'
                      : isBrowser
                        ? 'Download browser preview'
                        : configuredUrl
                          ? `Download for ${selected.label}`
                          : 'Check preview releases'}
                  </a>
                  {platform === 'mac' && links.macIntel && (
                    <a
                      className="install-secondary-button"
                      href={links.macIntel}
                      rel="noreferrer"
                    >
                      <Download size={16} /> Download for Intel Mac
                    </a>
                  )}
                  {!isBrowser && !configuredUrl && (
                    <p className="install-availability">
                      A public installer has not been linked yet. Check the
                      releases page for published preview downloads.
                    </p>
                  )}
                  {!isBrowser && (
                    <p className="install-availability">
                      Use a signed release from a trusted publisher. If your
                      system cannot verify the publisher, stop and check the
                      release notes.
                    </p>
                  )}
                  {isBrowser && !hasStore && (
                    <p className="install-availability">
                      A store version has not been published yet. The preview
                      uses your browser’s built-in “Load unpacked” option.
                    </p>
                  )}
                </div>
              </>
            )}
          </div>
          <div className="install-walkthrough">
            <p className="install-eyebrow">
              {isMobile
                ? 'ADD THE WEB APP TO YOUR HOME SCREEN'
                : 'THREE STEPS TO YOUR BOUNDARY'}
            </p>
            <ol>
              {(isMobile ? mobileSteps : steps).map(
                ({ title, text }, index) => (
                  <li key={title}>
                    <span className="install-step-number">
                      {isMobile ? (
                        index === 0 ? (
                          <Apple size={16} />
                        ) : (
                          <Smartphone size={16} />
                        )
                      ) : (
                        '0' + (index + 1)
                      )}
                    </span>
                    <div>
                      <h3>{title}</h3>
                      <p>{text}</p>
                    </div>
                  </li>
                ),
              )}
            </ol>
            {isBrowser && !hasStore && (
              <div className="install-browser-address">
                <label htmlFor="install-browser">Your browser</label>
                <select
                  id="install-browser"
                  value={browser}
                  onChange={(event) => {
                    setBrowser(event.target.value as keyof typeof browsers)
                    setCopyStatus('')
                  }}
                >
                  {Object.keys(browsers).map((name) => (
                    <option key={name}>{name}</option>
                  ))}
                </select>
                <label htmlFor="extensions-address">
                  Extensions page address
                </label>
                <div>
                  <input
                    id="extensions-address"
                    value={browsers[browser]}
                    readOnly
                    onFocus={(event) => event.target.select()}
                  />
                  <button
                    type="button"
                    onClick={() => void copyAddress()}
                    aria-label="Copy extensions page address"
                  >
                    <Copy size={16} />
                  </button>
                </div>
                {copyStatus && <p role="status">{copyStatus}</p>}
              </div>
            )}
          </div>
        </section>

        <AppInstall />
        {import.meta.env.PROD && (
          <section className="portable-download">
            <div>
              <h2>Take Aegis offline</h2>
              <p>
                Open a single file to compare up to 500 sites, review changes and check
                receipts. No sign-in needed. Download your draft before closing it.
              </p>
            </div>
            <a
              href="/Aegis-Planner.html"
              download="Aegis-Planner.html"
              className="install-primary-button"
            >
              <Download size={17} /> Download offline planner
            </a>
          </section>
        )}
        <section className="install-notes" aria-label="What to expect">
          <article>
            <LockKeyhole size={20} />
            <h3>You approve the change.</h3>
            <p>
              Desktop protection asks for administrator permission. Turn it off
              under Recovery before uninstalling. Closing the app leaves its
              installed rules in place.
            </p>
          </article>
          <article>
            <Laptop size={20} />
            <h3>A clear scope.</h3>
            <p>
              Desktop previews block listed hostnames through the system
              resolver. Apps with their own DNS, proxies, or cached connections
              may bypass it. Browser protection applies only inside the
              installed browser.
            </p>
          </article>
          <article>
            <ShieldCheck size={20} />
            <h3>Confirm it on your device.</h3>
            <p>
              After enabling protection, reopen a site you expect to be blocked.
              Each installation has its own settings; this web dashboard does
              not change an installed app automatically.
            </p>
          </article>
        </section>

        {!isBrowser && !isMobile && (
          <section
            className="install-advanced"
            aria-label="Remove desktop protection"
          >
            <div>
              <p className="install-eyebrow">RECOVERY</p>
              <h2>Already removed the app?</h2>
              <p>
                Aegis Recovery checks for remaining desktop rules and asks
                before removing them. It preserves other entries. If a signed
                recovery download is unavailable, reinstall Aegis and choose
                Recovery, then Remove protection.
              </p>
            </div>
            <div className="install-download-actions">
              <a
                href={recovery ?? releases}
                className="install-secondary-button"
                rel="noreferrer"
              >
                {recovery
                  ? 'Download Aegis Recovery'
                  : 'Check recovery releases'}{' '}
                <ExternalLink size={16} />
              </a>
              {platform === 'mac' && links.macIntelRecovery && (
                <a
                  href={links.macIntelRecovery}
                  className="install-secondary-button"
                  rel="noreferrer"
                >
                  Recovery for Intel Mac <Download size={16} />
                </a>
              )}
            </div>
          </section>
        )}
        <section className="install-advanced">
          <div>
            <p className="install-eyebrow">ALREADY HAVE A BLOCKER?</p>
            <h2>Keep using the tools you trust.</h2>
            <p>
              Advanced exports are available for DNS filters, routers, hosts
              files, and Safari content blockers.
            </p>
          </div>
          <Link to="/app/blocklists" className="install-secondary-button">
            Advanced exports <ArrowRight size={16} />
          </Link>
        </section>
      </main>
    </div>
  )
}
