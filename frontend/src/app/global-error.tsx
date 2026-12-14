'use client';

import { useEffect } from 'react';

/**
 * Last-resort net for a crash in the root layout itself. It replaces the whole document,
 * so it brings its own <html>/<body> and uses no providers, fonts or CSS variables.
 */
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error('Global render error:', error);
  }, [error]);

  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          minHeight: '100vh',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 12,
          padding: 24,
          textAlign: 'center',
          fontFamily: 'system-ui, sans-serif',
          background: '#f9fafb',
        }}
      >
        <h2 style={{ margin: 0, fontSize: 20, fontWeight: 600, color: '#111827' }}>Something went wrong</h2>
        <p style={{ margin: 0, maxWidth: 420, fontSize: 14, color: '#6a7282' }}>
          The app hit an unexpected problem. Try again, and if it keeps happening, reload the page.
        </p>
        {error.digest && <p style={{ margin: 0, fontSize: 12, color: '#9CA3AF' }}>Reference: {error.digest}</p>}
        <button
          type="button"
          onClick={reset}
          style={{ border: 'none', borderRadius: 8, background: '#155dfc', color: '#fff', fontWeight: 600, fontSize: 14, padding: '8px 16px', cursor: 'pointer' }}
        >
          Try again
        </button>
      </body>
    </html>
  );
}
