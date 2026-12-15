import { useState } from 'react'
import { ArrowDownToLine, Check, ChevronDown, PanelsTopLeft } from 'lucide-react'
import { promptInstall, useWebApp } from '../lib/web-app'
import './app-install.css'

export function AppInstall() {
  const { installed, prompt, offlineReady, updateReady } = useWebApp()
  const [showHelp, setShowHelp] = useState(false)
  const [pending, setPending] = useState(false)
  const appleMobile =
    /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)

  async function install() {
    if (!prompt) {
      setShowHelp(!showHelp)
      return
    }
    setPending(true)
    const accepted = await promptInstall()
    setPending(false)
    setShowHelp(!accepted)
  }

  return (
    <section className="app-install" aria-label="Aegis web app">
      <div className="app-install-body">
        <div className="app-install-symbol">
          <PanelsTopLeft size={21} aria-hidden />
        </div>
        <div className="app-install-text">
          <h2>{installed ? 'Aegis web app installed' : 'Aegis web app'}</h2>
          <p>Edit policies and check sites locally. Blocking needs the extension or desktop app.</p>
          <div className="app-install-state" role="status">
            {offlineReady && (
              <span>
                <Check size={14} aria-hidden /> Ready offline
              </span>
            )}
            {updateReady && 'Update ready. Save your work, then close all Aegis tabs and reopen.'}
          </div>
        </div>
        {!installed && (
          <button
            type="button"
            className="app-install-action"
            onClick={install}
            disabled={pending}
            aria-expanded={prompt ? undefined : showHelp}
          >
            {prompt ? (
              <ArrowDownToLine size={16} aria-hidden />
            ) : (
              <ChevronDown size={16} aria-hidden />
            )}
            {pending ? 'Opening…' : prompt ? 'Install web app' : 'Install options'}
          </button>
        )}
      </div>
      {!installed && showHelp && (
        <div className="app-install-help">
          {appleMobile ? (
            <p>
              Open this page in Safari, tap <b>Share</b>, choose <b>Add to Home Screen</b> and tap{' '}
              <b>Add</b>.
            </p>
          ) : (
            <p>
              Look for <b>Install</b> in the address bar or browser menu. On Android, check{' '}
              <b>Add to Home screen</b>. In Safari on Mac, use <b>File → Add to Dock</b>.
            </p>
          )}
          <p>
            If your browser has no install option, bookmark this page. Sign-in and account copies
            require a connection.
          </p>
        </div>
      )}
    </section>
  )
}
