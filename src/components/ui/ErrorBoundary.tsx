import { Component, type ErrorInfo, type ReactNode } from 'react';
import { getDictionary, resolveInitialLocale } from '../../i18n/I18nContext.tsx';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('TIME GUESS runtime error:', error, info.componentStack);
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const t = getDictionary(resolveInitialLocale());

    return (
      <div className="min-h-dvh flex items-center justify-center px-6 bg-[#111B36] text-[#F5F7FC]">
        <div className="lg-glass w-full max-w-sm rounded-[24px] p-8 text-center space-y-5 anim-surface-enter">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-[14px] bg-[#C62828]/25 border border-[#FCA5A5]/30">
            <span className="h-3 w-3 rounded-full bg-[#FCA5A5]" aria-hidden="true" />
          </div>
          <div className="space-y-1.5">
            <h1 className="font-display text-lg font-extrabold tracking-tight text-white">
              {t.common.errorBoundaryTitle}
            </h1>
            <p className="text-sm leading-relaxed text-[#C8D6F4]">
              {t.common.errorBoundaryBody}
            </p>
          </div>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="h-11 w-full rounded-[12px] bg-[#0057FF] text-white text-sm font-semibold shadow-[var(--shadow-cobalt)] hover:bg-[#1A6BFF] transition-colors duration-150"
          >
            {t.common.reloadGame}
          </button>
        </div>
      </div>
    );
  }
}
