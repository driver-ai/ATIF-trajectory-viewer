import { useEffect } from 'react'
import { Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { RoutedErrorBoundary } from './components/AppErrorBoundary'
import Layout from './components/Layout'
import Overview from './pages/Overview'
import QuickStart from './pages/QuickStart'
import TraceExplorer from './pages/TraceExplorer'
import SessionDetail from './pages/SessionDetail'
import Showcase from './pages/Showcase'
import AftInsights from './pages/AftInsights'
import Tasks from './pages/Tasks'
import Upload from './pages/Upload'
import TaskDetail from './pages/TaskDetail'
import TrajectoryViewer from './pages/TrajectoryViewer'
import { trackPageview } from './lib/analytics'

// Router-aware page-view tracker — fires for the initial render AND every
// client-side route change so GA4 sees the full SPA navigation flow.
function RouteTracker() {
  const loc = useLocation()
  useEffect(() => {
    trackPageview(loc.pathname + loc.search)
  }, [loc.pathname, loc.search])
  return null
}

export default function App() {
  return (
    <>
      <RouteTracker />
      {/* GRAPH-001 — boundary mounted INSIDE the router, keyed by
          location.pathname (RoutedErrorBoundary) so a caught render error resets
          on navigation. It catches render throws only. */}
      <RoutedErrorBoundary>
        <Routes>
          <Route element={<Layout />}>
            {/* DEC-007 — landing repointed to /capture; /sessions kept as a
                redirect so old links/bookmarks keep working (DEC-003). */}
            <Route index element={<Navigate to="/capture" replace />} />
            <Route path="capture" element={<TraceExplorer />} /> {/* plan 06 Task 5 — supersedes Sessions */}
            <Route path="sessions" element={<Navigate to="/capture" replace />} />
            <Route path="sessions/:id" element={<SessionDetail />} /> {/* RETAINED — plans 05/06 depend on it; ?group= thread link preserved */}
            <Route path="quickstart" element={<QuickStart />} />
            <Route path="overview" element={<Overview />} /> {/* RETAINED (URL-only) */}
            <Route path="insights" element={<AftInsights />} />
            <Route path="showcase" element={<Showcase />} /> {/* RETAINED, de-navved */}
            <Route path="tasks" element={<Tasks />} /> {/* RETAINED, de-navved */}
            <Route path="upload" element={<Upload />} />
            <Route path="tasks/:taskId" element={<TaskDetail />} />
            <Route path="tasks/:taskId/runs/:runId" element={<TrajectoryViewer />} />
            <Route path="*" element={<div className="p-8 text-zinc-400">Not found.</div>} />
          </Route>
        </Routes>
      </RoutedErrorBoundary>
    </>
  )
}
