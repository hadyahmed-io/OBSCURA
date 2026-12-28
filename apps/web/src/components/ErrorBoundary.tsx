import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Button } from '@obscura/ui';

interface State {
  error: Error | null;
}

export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  override state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Obscura stopped drawing this page', error, info.componentStack);
  }

  override render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="flex min-h-dvh items-center justify-center bg-ground p-6 text-ink">
        <div role="alert" className="w-full max-w-lg">
          <h1 className="text-xl font-bold">This page stopped working</h1>
          <p className="mt-2 text-sm text-soft">
            Everything you saved is safe on the server. Load the page again, or go back to the start
            if it keeps happening.
          </p>
          <div className="mt-5 flex gap-2">
            <Button variant="primary" onClick={() => window.location.reload()}>
              Load again
            </Button>
            <Button onClick={() => window.location.assign('/')}>Go to the start</Button>
          </div>
          <details className="mt-6 text-xs text-soft">
            <summary>Technical details</summary>
            <pre className="mt-2 overflow-x-auto rounded-md bg-sunk p-3 whitespace-pre-wrap">
              {this.state.error.message || String(this.state.error)}
            </pre>
          </details>
        </div>
      </div>
    );
  }
}
