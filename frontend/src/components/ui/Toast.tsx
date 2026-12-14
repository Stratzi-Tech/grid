'use client';

import React from 'react';
import { createPortal } from 'react-dom';
import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react';
import { tokens } from '@/design-system/tokens';

type ToastKind = 'success' | 'error' | 'info';

interface Toast {
  id: number;
  kind: ToastKind;
  message: string;
  /** Optional single action, e.g. "Undo". */
  action?: { label: string; run: () => void };
}

interface ToastContextValue {
  toast: (message: string, opts?: { kind?: ToastKind; action?: Toast['action'] }) => void;
  success: (message: string, action?: Toast['action']) => void;
  error: (message: string) => void;
}

const ToastContext = React.createContext<ToastContextValue | null>(null);

/**
 * Confirmation that an action landed. Without this, archiving or assigning an issue looks
 * identical to nothing happening - the app previously only ever spoke up via window.alert,
 * and only on failure.
 */
export function useToast(): ToastContextValue {
  const ctx = React.useContext(ToastContext);
  if (!ctx) {
    // A no-op keeps a component usable outside the provider rather than crashing it.
    return {
      toast: () => {},
      success: () => {},
      error: () => {},
    };
  }
  return ctx;
}

// Dark card, colored icon: reads the same over any page or modal, and the kind is never
// told by color alone (each has its own icon).
const ICONS: Record<ToastKind, { color: string; icon: React.ReactNode }> = {
  success: { color: '#4ADE80', icon: <CheckCircle2 size={16} /> },
  error: { color: '#F87171', icon: <AlertCircle size={16} /> },
  info: { color: '#60A5FA', icon: <Info size={16} /> },
};

/** At most this many on screen; the oldest goes first. */
const MAX_TOASTS = 3;

export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [toasts, setToasts] = React.useState<Toast[]>([]);
  const [mounted, setMounted] = React.useState(false);
  const nextId = React.useRef(1);
  const recent = React.useRef(new Map<string, number>());
  const lastErrorAt = React.useRef(0);

  React.useEffect(() => setMounted(true), []);

  const dismiss = React.useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const toast = React.useCallback<ToastContextValue['toast']>(
    (message, opts) => {
      const kind = opts?.kind ?? 'info';
      // The same message twice in a moment is one event told twice (e.g. the global API error
      // toast plus a caller's own toast of err.message). Show it once.
      const key = `${kind}:${message}`;
      const now = Date.now();
      const last = recent.current.get(key);
      if (last !== undefined && now - last < 3000 && !opts?.action) return;
      recent.current.set(key, now);
      // One error toast at a time. A failing page fires several (one per call, plus callers'
      // own fallbacks): the first, most specific one wins a burst; a later error replaces it.
      if (kind === 'error') {
        if (now - lastErrorAt.current < 3000) return;
        lastErrorAt.current = now;
      }
      const id = nextId.current++;
      setToasts((prev) => {
        const kept = kind === 'error' ? prev.filter((t) => t.kind !== 'error') : prev;
        return [...kept, { id, kind, message, action: opts?.action }].slice(-MAX_TOASTS);
      });
      // Every toast goes away on its own. Errors and anything with an action stay longer, so
      // there is time to read them; the X still closes one early.
      window.setTimeout(() => dismiss(id), kind === 'error' || opts?.action ? 7000 : 4000);
    },
    [dismiss]
  );

  const value = React.useMemo<ToastContextValue>(
    () => ({
      toast,
      success: (message, action) => toast(message, { kind: 'success', action }),
      error: (message) => toast(message, { kind: 'error' }),
    }),
    [toast]
  );

  return (
    <ToastContext.Provider value={value}>
      {children}
      {mounted &&
        createPortal(
          <div
            aria-live="polite"
            style={{
              position: 'fixed',
              bottom: 20,
              right: 20,
              left: 20,
              display: 'flex',
              flexDirection: 'column-reverse', // newest on top
              alignItems: 'flex-end',
              gap: 8,
              zIndex: 100030, // above modals and the confirm dialog
              pointerEvents: 'none',
            }}
          >
            <style>{`@keyframes grid-toast-in { from { opacity: 0; transform: translateY(8px) scale(0.98); } to { opacity: 1; transform: none; } }
@media (prefers-reduced-motion: reduce) { .grid-toast { animation: none !important; } }`}</style>
            {toasts.map((t) => {
              const k = ICONS[t.kind];
              return (
                <div
                  key={t.id}
                  className="grid-toast"
                  role={t.kind === 'error' ? 'alert' : 'status'}
                  style={{
                    pointerEvents: 'auto',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 10,
                    width: 'max-content',
                    maxWidth: 'min(420px, 100%)',
                    padding: '10px 8px 10px 14px',
                    borderRadius: 10,
                    background: '#1F2937',
                    color: '#F9FAFB',
                    border: '1px solid rgba(255,255,255,0.08)',
                    boxShadow: '0 10px 30px rgba(15,23,42,0.28), 0 2px 6px rgba(15,23,42,0.18)',
                    fontFamily: tokens.fontFamily.sans,
                    fontSize: 'var(--text-body)',
                    fontWeight: 500,
                    lineHeight: 1.4,
                    animation: 'grid-toast-in 180ms ease-out',
                  }}
                >
                  <span style={{ color: k.color, display: 'flex', flexShrink: 0 }}>{k.icon}</span>
                  <span style={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>{t.message}</span>

                  {t.action && (
                    <button
                      type="button"
                      onClick={() => {
                        t.action?.run();
                        dismiss(t.id);
                      }}
                      style={{
                        border: 'none',
                        borderRadius: 6,
                        background: 'rgba(255,255,255,0.1)',
                        color: '#FFFFFF',
                        fontWeight: 600,
                        fontSize: 'var(--text-small)',
                        cursor: 'pointer',
                        padding: '5px 10px',
                        flexShrink: 0,
                      }}
                    >
                      {t.action.label}
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => dismiss(t.id)}
                    aria-label="Dismiss"
                    style={{
                      border: 'none',
                      borderRadius: 6,
                      background: 'transparent',
                      color: '#9CA3AF',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      width: 28,
                      height: 28,
                      flexShrink: 0,
                    }}
                  >
                    <X size={14} />
                  </button>
                </div>
              );
            })}
          </div>,
          document.body
        )}
    </ToastContext.Provider>
  );
};

export default ToastProvider;
