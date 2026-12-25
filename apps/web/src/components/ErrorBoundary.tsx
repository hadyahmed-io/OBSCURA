import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Button } from '@obscura/ui';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends Component<Props, State> {
  override state: State = { hasError: false, errorMessage: '' };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, errorMessage: error.message || 'Unexpected rendering error.' };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[OBSCURA ErrorBoundary]', error, info.componentStack);
  }

  override render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#090B0E] text-[#E6EAF0] flex items-center justify-center p-6">
          <div className="max-w-md w-full rounded-[6px] border border-[#DC5B66]/40 bg-[#0E1116] p-6">
            <p className="font-mono text-[11px] uppercase tracking-wider text-[#EF8B94]">
              Runtime Boundary Triggered
            </p>
            <h1 className="mt-2 text-base font-semibold">The workspace encountered an error</h1>
            <p className="mt-2 text-xs leading-relaxed text-[#98A3B5]">
              {this.state.errorMessage}
            </p>
            <div className="mt-5 flex gap-2">
              <Button
                variant="primary"
                size="sm"
                onClick={() => {
                  this.setState({ hasError: false, errorMessage: '' });
                  window.location.href = '/';
                }}
              >
                Return to Command Center
              </Button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
