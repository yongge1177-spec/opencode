import { Component, type ErrorInfo, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { GoogleAuthBridge } from './components/GoogleAuthBridge';
import { OverlayFloatPage } from './components/OverlayFloatPage';
import './index.css';
import './lib/nativeDownload';
import { initializeBackgroundNotification } from './lib/backgroundNotification';

interface ErrorBoundaryState {
  error: Error | null;
}

class ErrorBoundary extends Component<{ children: ReactNode }, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[Horus UI Error]', error, info);
  }

  render() {
    if (this.state.error) {
      return (
        <div className="flex min-h-[100dvh] flex-col items-center justify-center bg-white dark:bg-[#0B0F17] px-6 text-center text-zinc-900 dark:text-zinc-100">
          <h1 className="font-display text-lg font-semibold">Horus encountered a display error</h1>
          <p className="mt-2 max-w-md text-sm text-zinc-500 dark:text-zinc-400">{this.state.error.message}</p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-5 rounded-full bg-zinc-900 dark:bg-white px-5 py-2.5 text-sm font-semibold text-white dark:text-zinc-900"
          >
            Reload
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

const isOverlayFloat = new URLSearchParams(window.location.search).get('horus_overlay') === '1';
const isGoogleAuthBridge = new URLSearchParams(window.location.search).get('horus_auth') === 'google';

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>{isGoogleAuthBridge ? <GoogleAuthBridge /> : isOverlayFloat ? <OverlayFloatPage /> : <App />}</ErrorBoundary>,
);

if (!isOverlayFloat) {
  void initializeBackgroundNotification().catch((error) => {
    console.warn('[Horus background notification]', error);
  });
}
