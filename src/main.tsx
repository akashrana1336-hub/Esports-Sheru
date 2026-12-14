import { Component, StrictMode, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import { BrandingProvider } from './context/BrandingContext.tsx';
import './index.css';

if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  try {
    registerSW({
      immediate: true,
      onRegisterError(error) {
        console.warn('Service worker registration notice:', error);
      },
    });
  } catch (err) {
    console.warn('Service worker initialization skipped:', err);
  }
}

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

class AppErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  declare props: Readonly<ErrorBoundaryProps>;
  public state: ErrorBoundaryState = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, message: error?.message || 'Unexpected application error' };
  }

  componentDidCatch(error: Error) {
    console.error('Root ErrorBoundary caught error:', error);
  }

  handleRecover = () => {
    try {
      sessionStorage.removeItem('sheru_chunk_reloaded');
    } catch {
      // ignore
    }
    if (typeof caches !== 'undefined') {
      caches
        .keys()
        .then((keys) => Promise.all(keys.map((k) => caches.delete(k))))
        .catch(() => {})
        .finally(() => window.location.reload());
      return;
    }
    window.location.reload();
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-[100dvh] bg-[#07080d] text-white flex flex-col items-center justify-center px-6 text-center">
          <div className="w-full max-w-sm bg-[#0f131d] border border-amber-500/30 rounded-3xl p-6 space-y-4 shadow-2xl">
            <img
              src="/assets/aistudio/66816a4c-48dd-4e0d-9d7d-d6484a7f52a2_d34d1b76.png"
              alt="Sheru Esports"
              className="w-16 h-16 rounded-2xl mx-auto object-cover border border-amber-500/40"
            />
            <h1 className="text-lg font-black uppercase tracking-tight">Refreshing Arena</h1>
            <p className="text-xs text-zinc-400 leading-relaxed">
              A new update was detected. Tap below to load the latest version cleanly.
            </p>
            <button
              type="button"
              onClick={this.handleRecover}
              className="w-full min-h-[46px] rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 text-black font-black text-xs uppercase tracking-wider shadow-lg"
            >
              Reload App Now
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AppErrorBoundary>
      <BrowserRouter>
        <BrandingProvider>
          <App />
        </BrandingProvider>
      </BrowserRouter>
    </AppErrorBoundary>
  </StrictMode>,
);
