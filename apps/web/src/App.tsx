import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Button } from '@obscura/ui';
import { ObscuraMark } from './components/Brand.js';
import { LoadingLine } from './components/CaseSection.js';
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
const HomePage = lazy(() =>
  import('./pages/HomePage.js').then((m) => ({ default: m.HomePage })),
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

/** The server could not be asked who is signed in. That is not a reason to show a sign-in form. */
function ServerUnreachable() {
  const hydrate = useAuthStore((s) => s.hydrate);
  const [trying, setTrying] = useState(false);

  // The page is often up a few seconds before the server. Nobody should have to press a button then.
  useEffect(() => {
    const timer = window.setInterval(() => void hydrate(), 3000);
    return () => window.clearInterval(timer);
  }, [hydrate]);

  return (
    <div className="flex min-h-dvh items-center justify-center bg-ground p-6 text-ink">
      <div role="alert" className="w-full max-w-md">
        <ObscuraMark className="h-10 w-10 text-accent" />
        <h1 className="mt-5 text-xl font-bold">Obscura’s server is not answering</h1>
        <p className="mt-2 text-sm text-soft">
          It may still be starting. This page keeps trying and opens by itself once the server answers.
        </p>
        <Button
          variant="primary"
          className="mt-5"
          loading={trying}
          onClick={() => {
            setTrying(true);
            void hydrate().finally(() => setTrying(false));
          }}
        >
          Try now
        </Button>
      </div>
    </div>
  );
}

function ProtectedRoute({ children }: { children: ReactNode }) {
  const status = useAuthStore((s) => s.status);

  if (status === 'unreachable') return <ServerUnreachable />;
  if (status === 'loading') {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-ground">
        <LoadingLine>Opening Obscura</LoadingLine>
      </div>
    );
  }
  if (status === 'unauthenticated') {
    return <Navigate to="/auth" replace />;
  }

  return (
    <AppShell>
      <Suspense fallback={<LoadingLine>Loading</LoadingLine>}>{children}</Suspense>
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
          ) : status === 'unreachable' ? (
            <ServerUnreachable />
          ) : (
            <Suspense fallback={<LoadingLine>Loading</LoadingLine>}>
              <AuthPage />
            </Suspense>
          )
        }
      />
      <Route
        path="/"
        element={
          <ProtectedRoute>
            <HomePage />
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
