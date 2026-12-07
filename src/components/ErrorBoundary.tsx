import React from 'react';

type Props = { children: React.ReactNode };
type State = { hasError: boolean };

export class ErrorBoundary extends React.Component<Props, State> {
  state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('[Smoky Zone] App render failed:', error, info.componentStack);
  }

  render() {
    if (this.state.hasError) {
      return (
        <main className="min-h-screen bg-[#050811] text-white flex items-center justify-center px-6 py-16">
          <section className="w-full max-w-md text-center">
            <p className="text-[#1E90FF] text-xs font-semibold tracking-[0.25em] uppercase">Smoky Zone</p>
            <h1 className="mt-4 text-2xl font-bold">We hit a loading issue.</h1>
            <p className="mt-3 text-sm leading-6 text-slate-300">The page could not finish loading. Your content has not been deleted. Reload to try again.</p>
            <button type="button" onClick={() => window.location.reload()} className="mt-7 rounded-xl bg-[#1E90FF] px-6 py-3 text-sm font-semibold text-white">Reload website</button>
          </section>
        </main>
      );
    }
    return this.props.children;
  }
}
