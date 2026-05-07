import React, { useState } from 'react';
import { authAPI } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';

export default function LoginPage() {
  const { login } = useAuth();
  const { addToast } = useToast();

  // Step 1: company code  |  Step 2: user credentials
  const [step, setStep]               = useState(1);
  const [tenantCode, setTenantCode]   = useState('');
  const [tenantName, setTenantName]   = useState('');
  const [email, setEmail]             = useState('');
  const [password, setPassword]       = useState('');
  const [loading, setLoading]         = useState(false);
  const [error, setError]             = useState('');

  // ── Step 1: validate company code ────────────────────────────
  const handleCompanySubmit = async (e) => {
    e.preventDefault();
    if (!tenantCode.trim()) return;
    setLoading(true); setError('');
    try {
      const { data } = await authAPI.lookupTenant(tenantCode.trim().toUpperCase());
      setTenantName(data.name);
      setStep(2);
    } catch (err) {
      setError(err.response?.data?.error || 'Company code not found');
    }
    setLoading(false);
  };

  // ── Step 2: user login ────────────────────────────────────────
  const handleLoginSubmit = async (e) => {
    e.preventDefault();
    setLoading(true); setError('');
    try {
      const { data } = await authAPI.login(email, password, tenantCode);
      login(data.token, data.user);
      addToast(`Welcome, ${data.user.name} — ${data.user.tenantName}`, 'success');
    } catch (err) {
      setError(err.response?.data?.error || 'Authentication failed');
    }
    setLoading(false);
  };

  return (
    <div className="login-page">
      <div style={{ textAlign: 'center', marginBottom: 24, color: '#718096', fontSize: 12 }}>
        {/*<div style={{ fontSize: 32, marginBottom: 8, color: '#005686' }}>&#9783;</div>
         <div style={{ fontSize: 11, letterSpacing: 3, textTransform: 'uppercase', color: '#005686', fontWeight: 700 }}>
          DSS PLM Enterprise
        </div>*/}
      </div>

      <div className="login-card">
        <div className="login-header">
          <div className="login-logo">&#9783;</div>
          <div className="login-title">Sign In</div>
          <div className="login-sub">Product Lifecycle Management</div>
        </div>

        {/* ── Step indicator ─────────────────────────────────── */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 0, padding: '12px 24px 0' }}>
          {[1, 2].map((s, i) => (
            <React.Fragment key={s}>
              <div style={{
                width: 28, height: 28, borderRadius: '50%', display: 'flex',
                alignItems: 'center', justifyContent: 'center',
                fontSize: 12, fontWeight: 700,
                background: step >= s ? '#005686' : '#e2e8f0',
                color: step >= s ? 'white' : '#a0aec0',
                transition: 'all 0.25s',
              }}>{s}</div>
              {i < 1 && (
                <div style={{
                  flex: 1, height: 2, margin: '0 6px',
                  background: step > s ? '#005686' : '#e2e8f0',
                  transition: 'all 0.25s', minWidth: 40,
                }} />
              )}
            </React.Fragment>
          ))}
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-around', padding: '4px 16px 0', fontSize: 10, color: '#a0aec0', fontWeight: 600, textTransform: 'uppercase', letterSpacing: 0.5 }}>
          <span style={{ color: step >= 1 ? '#005686' : '#a0aec0' }}>Company</span>
          <span style={{ color: step >= 2 ? '#005686' : '#a0aec0' }}>User Login</span>
        </div>

        {/* ── Step 1: Company Code ───────────────────────────── */}
        {step === 1 && (
          <form className="login-body" onSubmit={handleCompanySubmit}>
            {error && (
              <div className="alert alert-danger" style={{ marginBottom: 16 }}>
                <span>&#9888;</span> {error}
              </div>
            )}
            <div className="login-field">
              <label>Company Code</label>
              <input
                type="text"
                value={tenantCode}
                onChange={e => setTenantCode(e.target.value.toUpperCase())}
                placeholder="e.g. DSS, ACME"
                required
                autoFocus
                style={{ textTransform: 'uppercase', letterSpacing: '0.15em', fontWeight: 700, fontSize: 15 }}
              />
              <div style={{ fontSize: 11, color: '#a0aec0', marginTop: 4 }}>
                Enter your company's unique access code
              </div>
            </div>
            <button type="submit" className="login-btn" disabled={loading || !tenantCode.trim()}>
              {loading ? 'Checking…' : 'Continue →'}
            </button>
          </form>
        )}

        {/* ── Step 2: User Email + Password ─────────────────── */}
        {step === 2 && (
          <form className="login-body" onSubmit={handleLoginSubmit}>
            {/* Company banner */}
            <div style={{
              background: '#ebf8ff', border: '1px solid #bee3f8',
              borderRadius: 6, padding: '8px 12px', marginBottom: 14,
              display: 'flex', alignItems: 'center', justifyContent: 'space-between',
            }}>
              <div>
                <div style={{ fontSize: 10, color: '#3182ce', fontWeight: 700, textTransform: 'uppercase', letterSpacing: 1 }}>Company</div>
                <div style={{ fontSize: 13, fontWeight: 700, color: '#2c5282' }}>
                  {tenantName} <span style={{ fontFamily: 'monospace', fontSize: 11, color: '#3182ce', marginLeft: 4 }}>[{tenantCode}]</span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => { setStep(1); setError(''); setEmail(''); setPassword(''); }}
                style={{ background: 'none', border: 'none', color: '#3182ce', cursor: 'pointer', fontSize: 11, fontWeight: 600 }}
              >
                ← Change
              </button>
            </div>

            {error && (
              <div className="alert alert-danger" style={{ marginBottom: 14 }}>
                <span>&#9888;</span> {error}
              </div>
            )}
            <div className="login-field">
              <label>Email Address</label>
              <input
                type="email"
                value={email}
                onChange={e => setEmail(e.target.value)}
                placeholder="you@company.com"
                required
                autoFocus
              />
            </div>
            <div className="login-field">
              <label>Password</label>
              <input
                type="password"
                value={password}
                onChange={e => setPassword(e.target.value)}
                required
              />
            </div>
            <button type="submit" className="login-btn" disabled={loading}>
              {loading ? 'Authenticating…' : 'Sign In'}
            </button>
          </form>
        )}

        <div className="login-footer">
          DSS PLM v3.0 &nbsp;&bull;&nbsp; Multi-Tenant Enterprise Platform
        </div>
      </div>
    </div>
  );
}
