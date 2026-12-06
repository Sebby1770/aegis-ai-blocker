// Use the same imports for React.lazy and navigation intent, so a focused
// sidebar link can start loading its page before a click.
export const dashboardRoutes = {
  '/app': () => import('./pages/dashboard/Setup').then((m) => ({ default: m.Setup })),
  '/app/protection': () =>
    import('./pages/dashboard/Protection').then((m) => ({ default: m.Protection })),
  '/app/blocklists': () =>
    import('./pages/dashboard/Blocklists').then((m) => ({ default: m.Blocklists })),
  '/app/library': () => import('./pages/dashboard/Library').then((m) => ({ default: m.Library })),
  '/app/account': () => import('./pages/dashboard/Account').then((m) => ({ default: m.Account })),
}

export function preloadDashboardPage(to: string) {
  if (!Object.hasOwn(dashboardRoutes, to) || !navigator.onLine) return
  void dashboardRoutes[to as keyof typeof dashboardRoutes]().catch(() => {
    // The route boundary handles a failed import if the user navigates.
  })
}
