import { lazy, Suspense, useEffect, type ReactNode } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { ErrorBoundary } from './components/ErrorBoundary.js';
import { AppShell } from './layouts/AppShell.js';
import { useAuthStore } from './stores/auth-store.js';

const ActivityLogPage = lazy(() =>
  import('./pages/ActivityLogPage.js').then((m) => ({ default: m.ActivityLogPage })),
);
const AnalysisPage = lazy(() =>
  import('./pages/AnalysisPage.js').then((m) => ({ default: m.AnalysisPage })),
);
const AuthPage = lazy(() =>
  import('./pages/AuthPage.js').then((m) => ({ default: m.AuthPage })),
);
const CommandCenterPage = lazy(() =>
  import('./pages/CommandCenterPage.js').then((m) => ({ default: m.CommandCenterPage })),
);
const EntityExplorerPage = lazy(() =>
  import('./pages/EntityExplorerPage.js').then((m) => ({ default: m.EntityExplorerPage })),
);
const EvidenceRepositoryPage = lazy(() =>
  import('./pages/EvidenceRepositoryPage.js').then((m) => ({ default: m.EvidenceRepositoryPage })),
);
const GlobalSearchPage = lazy(() =>
  import('./pages/GlobalSearchPage.js').then((m) => ({ default: m.GlobalSearchPage })),
);
const HypothesesPage = lazy(() =>
  import('./pages/HypothesesPage.js').then((m) => ({ default: m.HypothesesPage })),
);
const InvestigationsPage = lazy(() =>
  import('./pages/InvestigationsPage.js').then((m) => ({ default: m.InvestigationsPage })),
);
const InvestigationWorkspacePage = lazy(() =>
  import('./pages/InvestigationWorkspacePage.js').then((m) => ({
    default: m.InvestigationWorkspacePage,
  })),
);
const RelationshipGraphPage = lazy(() =>
  import('./pages/RelationshipGraphPage.js').then((m) => ({ default: m.RelationshipGraphPage })),
);
const ReportsPage = lazy(() =>
  import('./pages/ReportsPage.js').then((m) => ({ default: m.ReportsPage })),
);
const SettingsPage = lazy(() =>
  import('./pages/SettingsPage.js').then((m) => ({ default: m.SettingsPage })),
);
const TimelinePage = lazy(() =>
  import('./pages/TimelinePage.js').then((m) => ({ default: m.TimelinePage })),
);

function RouteLoadingFallback() {
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex min-h-[320px] items-center justify-center"
    >
      <div className="text-center space-y-2">
        <div className="mx-auto h-5 w-5 rounded-full border-2 border-[#5B8DEF] border-t-transparent animate-spin" />
        <p className="font-mono text-[11px] text-[#738096]">Loading workspace module…</p>
      </div>
    </div>
  );
}

function ProtectedRoute({ children }: { children: ReactNode }) {
  const status = useAuthStore((s) => s.status);

  if (status === 'loading') {
    return (
      <div className="min-h-screen bg-[#090B0E] flex items-center justify-center">
        <div className="text-center space-y-2" role="status" aria-live="polite">
          <div className="mx-auto h-6 w-6 rounded-full border-2 border-[#5B8DEF] border-t-transparent animate-spin" />
          <p className="font-mono text-xs text-[#738096]">Verifying investigator session…</p>
        </div>
      </div>
    );
  }

  if (status === 'unauthenticated') {
    return <Navigate to="/auth" replace />;
  }

  return (
    <AppShell>
      <Suspense fallback={<RouteLoadingFallback />}>{children}</Suspense>
    </AppShell>
  );
}

export function AppRoutes() {
  const status = useAuthStore((s) => s.status);

  return (
    <Routes>
      <Route
        path="/auth"
        element={
          status === 'authenticated' ? (
            <Navigate to="/" replace />
          ) : (
            <Suspense fallback={<RouteLoadingFallback />}>
              <AuthPage />
            </Suspense>
          )
        }
      />
      <Route
        path="/"
        element={
          <ProtectedRoute>
            <CommandCenterPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/investigations"
        element={
          <ProtectedRoute>
            <InvestigationsPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/investigations/:id"
        element={
          <ProtectedRoute>
            <InvestigationWorkspacePage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/evidence"
        element={
          <ProtectedRoute>
            <EvidenceRepositoryPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/entities"
        element={
          <ProtectedRoute>
            <EntityExplorerPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/graph"
        element={
          <ProtectedRoute>
            <RelationshipGraphPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/timeline"
        element={
          <ProtectedRoute>
            <TimelinePage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/analysis"
        element={
          <ProtectedRoute>
            <AnalysisPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/hypotheses"
        element={
          <ProtectedRoute>
            <HypothesesPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/search"
        element={
          <ProtectedRoute>
            <GlobalSearchPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/reports"
        element={
          <ProtectedRoute>
            <ReportsPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/activity"
        element={
          <ProtectedRoute>
            <ActivityLogPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/settings"
        element={
          <ProtectedRoute>
            <SettingsPage />
          </ProtectedRoute>
        }
      />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export function App() {
  const hydrate = useAuthStore((s) => s.hydrate);

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  return (
    <ErrorBoundary>
      <BrowserRouter>
        <AppRoutes />
      </BrowserRouter>
    </ErrorBoundary>
  );
}
