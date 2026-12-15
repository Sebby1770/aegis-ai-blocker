import { useSyncExternalStore } from 'react'

type InstallPrompt = Event & {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}
type WebAppState = {
  installed: boolean
  prompt: InstallPrompt | null
  offlineReady: boolean
  updateReady: boolean
}

let state: WebAppState = {
  installed: false,
  prompt: null,
  offlineReady: false,
  updateReady: false,
}
const listeners = new Set<() => void>()

function publish(change: Partial<WebAppState>) {
  state = { ...state, ...change }
  listeners.forEach((notify) => notify())
}

function subscribe(notify: () => void) {
  listeners.add(notify)
  return () => listeners.delete(notify)
}

export function useWebApp() {
  return useSyncExternalStore(subscribe, () => state)
}

export async function promptInstall() {
  const prompt = state.prompt
  if (!prompt) return false
  publish({ prompt: null })
  try {
    await prompt.prompt()
    return (await prompt.userChoice).outcome === 'accepted'
  } catch {
    return false
  }
}

async function prepareOffline() {
  const workers = navigator.serviceWorker
  const check = () => workers.controller?.postMessage('aegis:check-shell')
  workers.addEventListener('controllerchange', () => {
    publish({ offlineReady: false, updateReady: false })
    check()
  })
  workers.addEventListener('message', (event) => {
    if (event.source === workers.controller && event.data?.type === 'aegis:shell') {
      publish({ offlineReady: event.data.ready === true })
    }
  })
  // A previously installed build can work while this device is offline,
  // even if registration of a newer build fails.
  check()
  const registration = await workers.register('/sw.js', { updateViaCache: 'none' })
  function watchUpdate() {
    const update = registration.installing
    const inspect = () =>
      publish({ updateReady: Boolean(registration.waiting && registration.active) })
    inspect()
    update?.addEventListener('statechange', inspect)
  }
  registration.addEventListener('updatefound', watchUpdate)
  watchUpdate()
  check()
}

// Capture the browser's single-use prompt even when the install or dashboard
// page is lazy-loaded later. No policy, auth or browsing data enters this store.
export function startWebApp() {
  const appMode = window.matchMedia('(display-mode: standalone)')
  const standalone = () =>
    appMode.matches || (navigator as Navigator & { standalone?: boolean }).standalone === true
  publish({ installed: standalone() })
  appMode.addEventListener?.('change', () => publish({ installed: standalone() }))
  window.addEventListener('appinstalled', () => publish({ installed: true, prompt: null }))
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault()
    publish({ prompt: event as InstallPrompt })
  })
  if (import.meta.env.PROD && 'serviceWorker' in navigator) {
    // A denied storage request should never prevent the online app loading.
    void prepareOffline().catch(() => {})
  }
}
