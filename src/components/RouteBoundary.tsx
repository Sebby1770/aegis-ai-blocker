import { Component, type ReactNode } from 'react'

export class RouteBoundary extends Component<
  { children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  render() {
    if (this.state.failed) {
      return (
        <main className="route-loading" role="alert">
          <h1>This page couldn’t open.</h1>
          <p>
            Check your connection and reload to try again. Your saved policy
            stays in this browser.
          </p>
          <button
            className="primary-button"
            type="button"
            onClick={() => window.location.reload()}
          >
            Reload page
          </button>
        </main>
      )
    }
    return this.props.children
  }
}
