import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'Beklenmeyen bir uygulama hatası oluştu.',
    };
  }

  componentDidCatch(error: Error): void {
    console.error('KapıQR ErrorBoundary caught:', error);
  }

  render(): React.ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="max-w-lg w-full bg-white border border-slate-200 rounded-2xl p-8 shadow-sm">
          <div className="flex items-center gap-3 text-rose-600 mb-4">
            <AlertTriangle className="w-6 h-6 shrink-0" />
            <h1 className="text-xl font-bold text-slate-900">Bir sorun oluştu</h1>
          </div>
          <p className="text-sm text-slate-600 leading-relaxed mb-4">
            Uygulama beklenmeyen bir durumla karşılaştı. Oturumunuzu veya bağlantınızı yenileyerek devam edebilirsiniz.
          </p>
          <pre className="text-xs font-mono bg-slate-100 text-slate-700 p-3 rounded-lg overflow-x-auto mb-6 max-h-40">
            {this.state.message}
          </pre>
          <button
            type="button"
            onClick={() => {
              this.setState({ hasError: false, message: '' });
              window.location.reload();
            }}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-slate-900 text-white text-sm font-semibold hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
            Sayfayı Yenile
          </button>
        </div>
      </div>
    );
  }
}
