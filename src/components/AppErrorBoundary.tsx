import { Component, type ErrorInfo, type ReactNode } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { AlertTriangle } from 'lucide-react'

// GRAPH-001 — a React error boundary catches RENDER throws (e.g. a malformed
// graph reaching a renderer) and shows a recoverable dark fallback instead of
// white-screening the whole app. Error boundaries MUST be class components —
// there is no hooks equivalent for getDerivedStateFromError/componentDidCatch.
// Async egress errors (sync/upload fetch failures) are OUT OF SCOPE here — they
// never surface during render, so they get their own try/catch at the call site.

interface Props {
  children: ReactNode
}

interface State {
  error: Error | null
}

export class AppErrorBoundary extends Component<Props, State> {
  state: State = { error: null }

  static getDerivedStateFromError(error: Error): State {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    // Surface the crash for debugging; the fallback UI is the user-facing recovery.
    console.error('AppErrorBoundary caught a render error:', error, info)
  }

  render(): ReactNode {
    const { error } = this.state
    if (!error) return this.props.children

    return (
      <div className="grid min-h-full place-items-center p-8">
        <div className="card w-full max-w-md p-6 text-center">
          <div className="mx-auto mb-4 grid h-11 w-11 place-items-center rounded-full bg-rose-500/15 text-rose-300">
            <AlertTriangle size={20} />
          </div>
          <h1 className="text-lg font-semibold text-white">Something went wrong</h1>
          <p className="mt-2 text-sm text-zinc-400">
            This view hit an unexpected error and couldn&rsquo;t render. Reload the page, or head
            back to the capture logs.
          </p>
          {error.message && (
            <pre className="mt-4 overflow-x-auto rounded-10 bg-code px-3 py-2 text-left text-xs text-fg-tertiary">
              {error.message}
            </pre>
          )}
          <div className="mt-5 flex items-center justify-center gap-2">
            <button type="button" className="btn-primary" onClick={() => window.location.reload()}>
              Reload
            </button>
            <Link to="/capture" className="btn-ghost">
              Back to Capture logs
            </Link>
          </div>
        </div>
      </div>
    )
  }
}

/** Router-aware wrapper: keying the boundary by `location.pathname` remounts it
 *  on navigation, so a caught render error clears when the user moves to another
 *  route (mounted INSIDE the router — never above <BrowserRouter> in main.tsx,
 *  which would make the fallback sticky). */
export function RoutedErrorBoundary({ children }: { children: ReactNode }) {
  const location = useLocation()
  return <AppErrorBoundary key={location.pathname}>{children}</AppErrorBoundary>
}
