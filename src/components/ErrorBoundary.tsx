import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertCircle } from 'lucide-react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'An unexpected error occurred.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Application ErrorBoundary caught:', error, info);
  }

  render() {
    if (this.state.hasError) {
      let friendly = 'Something went wrong while loading EDWARDS ESCALE.';
      try {
        const parsed = JSON.parse(this.state.message);
        if (parsed?.error) friendly = `Database error: ${parsed.error}`;
      } catch {
        // non-JSON error
      }
      return (
        <div className="min-h-screen obsidian-canvas flex items-center justify-center p-6">
          <div className="max-w-md w-full surface-panel rounded-xl p-8 text-center space-y-4">
            <div className="w-11 h-11 rounded-lg bg-rose-500/15 border border-rose-400/30 text-rose-300 flex items-center justify-center mx-auto">
              <AlertCircle className="w-6 h-6" />
            </div>
            <h1 className="font-display text-2xl font-semibold text-white">
              Unable to display this view
            </h1>
            <p className="text-sm text-[#C4BDD6] leading-relaxed">{friendly}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="btn-violet px-4 py-2 text-sm font-medium rounded-md cursor-pointer"
            >
              Reload Page
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
