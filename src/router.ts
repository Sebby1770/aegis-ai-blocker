import { useEffect, useState } from 'react'

// Minimal history-based router; the Link component lives in components/Link.

type Route = { pathname: string; reviewHost?: string }

export function useRoute() {
  const [route, setRoute] = useState<Route>({ pathname: window.location.pathname })

  useEffect(() => {
    const onPopState = (event: PopStateEvent) =>
      setRoute({
        pathname: window.location.pathname,
        reviewHost: typeof event.state?.reviewHost === 'string' ? event.state.reviewHost : undefined,
      })
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [])

  return route
}

export function usePathname() {
  return useRoute().pathname
}

export function navigate(to: string, reviewHost?: string) {
  if (to === window.location.pathname + window.location.search + window.location.hash) {
    if (!reviewHost) return
  } else {
    window.history.pushState({}, '', to)
  }
  // Only the in-memory transition carries the preview. Keep it out of
  // the URL and persistent browser history, including after a reload.
  window.dispatchEvent(new PopStateEvent('popstate', { state: { reviewHost } }))
  window.scrollTo({ top: 0, behavior: 'instant' })
}
