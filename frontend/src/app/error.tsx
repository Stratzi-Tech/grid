'use client';

import { useEffect } from 'react';

/**
 * Route-level safety net: a render error in any page lands here instead of a blank screen.
 * The real error goes to the console; the user gets plain words and a way forward.
 */
export default function RouteError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error('Route render error:', error);
  }, [error]);

  return (
    <div
      role="alert"
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 12,
        minHeight: '60vh',
        padding: 24,
        textAlign: 'center',
        fontFamily: 'var(--font-sans, system-ui, sans-serif)',
      }}
    >
      <h2 style={{ margin: 0, fontSize: 20, fontWeight: 600, color: '#111827' }}>Something went wrong</h2>
      <p style={{ margin: 0, maxWidth: 420, fontSize: 14, color: '#6a7282' }}>
        This page hit an unexpected problem. Try again, and if it keeps happening, reload the page.
      </p>
      {error.digest && <p style={{ margin: 0, fontSize: 12, color: '#9CA3AF' }}>Reference: {error.digest}</p>}
      <div style={{ display: 'flex', gap: 8 }}>
        <button
          type="button"
          onClick={reset}
          style={{ border: 'none', borderRadius: 8, background: '#155dfc', color: '#fff', fontWeight: 600, fontSize: 14, padding: '8px 16px', cursor: 'pointer' }}
        >
          Try again
        </button>
        <button
          type="button"
          onClick={() => window.location.reload()}
          style={{ border: '1px solid #d1d5db', borderRadius: 8, background: '#fff', color: '#374151', fontWeight: 600, fontSize: 14, padding: '8px 16px', cursor: 'pointer' }}
        >
          Reload page
        </button>
      </div>
    </div>
  );
}
