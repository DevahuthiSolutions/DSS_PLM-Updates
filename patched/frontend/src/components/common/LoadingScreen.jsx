import React, { useEffect, useState } from 'react';

export default function LoadingScreen({ onComplete }) {
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    let prog = 0;
    const interval = setInterval(() => {
      prog += 2;
      setProgress(Math.min(prog, 100));
      if (prog >= 100) {
        clearInterval(interval);
        setTimeout(onComplete, 300);
      }
    }, 25);
    return () => clearInterval(interval);
  }, [onComplete]);

  return (
    <div className="loading-screen">
      <div className="loading-logo">
        <span style={{ fontSize: 28, color: 'white' }}>&#9783;</span>
      </div>
      <div className="loading-title">DSS PLM</div>
      <div className="loading-sub">Product Lifecycle Management</div>
      <div className="loading-bar">
        <div className="loading-fill" style={{ width: `${progress}%`, animation: 'none', transition: 'width 0.1s ease' }} />
      </div>
      <div style={{ color: 'rgba(255,255,255,0.5)', fontSize: 12, marginTop: 12, letterSpacing: 1 }}>
        Initializing modules... {Math.round(progress)}%
      </div>
    </div>
  );
}
