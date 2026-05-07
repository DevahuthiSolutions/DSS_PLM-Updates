import React, { useState, useCallback, Component } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ToastProvider } from './context/ToastContext';
import LoadingScreen from './components/common/LoadingScreen';
import LoginPage from './components/common/LoginPage';
import AppLayout from './components/layout/AppLayout';

// ── Error boundary: shows the actual error instead of a blank page ──
class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }
  static getDerivedStateFromError(err) {
    return { error: err };
  }
  componentDidCatch(err, info) {
    console.error('[DSS PLM] Component error:', err, info?.componentStack);
  }
  render() {
    if (this.state.error) {
      return (
        <div style={{
          display: 'flex', flexDirection: 'column', alignItems: 'center',
          justifyContent: 'center', height: '100vh', gap: 16, padding: 32,
          background: '#f5f6f8', fontFamily: 'Arial, sans-serif',
        }}>
          <div style={{ fontSize: 32 }}>⚠</div>
          <div style={{ fontSize: 17, fontWeight: 700, color: '#1a2332' }}>
            Something went wrong
          </div>
          <div style={{
            background: '#fff5f5', border: '1px solid #fed7d7', borderRadius: 4,
            padding: '12px 20px', maxWidth: 640, width: '100%',
            fontFamily: "'Courier New', monospace", fontSize: 13, color: '#c53030',
            wordBreak: 'break-word',
          }}>
            {this.state.error.message || String(this.state.error)}
          </div>
          <button
            style={{
              padding: '8px 20px', background: '#005686', color: 'white',
              border: 'none', borderRadius: 2, cursor: 'pointer', fontSize: 13,
            }}
            onClick={() => this.setState({ error: null })}
          >
            Try again
          </button>
          <div style={{ fontSize: 12, color: '#718096' }}>
            Check the browser console (F12) for the full stack trace.
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function AppInner() {
  const [booted, setBooted] = useState(false);
  const { user } = useAuth();

  const handleBootComplete = useCallback(() => setBooted(true), []);

  if (!booted) return <LoadingScreen onComplete={handleBootComplete} />;
  if (!user)   return <LoginPage />;
  return <AppLayout />;
}

export default function App() {
  return (
    <ErrorBoundary>
      <ToastProvider>
        <AuthProvider>
          <AppInner />
        </AuthProvider>
      </ToastProvider>
    </ErrorBoundary>
  );
}
