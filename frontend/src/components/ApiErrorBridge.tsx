'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useToast } from './ui';
import { ApiError, notifyApiError, setApiErrorNotifier, setApiUnauthorizedHandler } from '../lib/api/client';
import { loginHref } from '../lib/loginRedirect';

/**
 * Connects the api client (plain module, no React) to the app: API errors become toasts,
 * an expired session becomes a soft redirect to /login, and an ApiError that nobody caught
 * (including from a `silent` call) still reaches the user. Mounted once in the root layout,
 * inside <ToastProvider>. Renders nothing.
 */
export default function ApiErrorBridge() {
  const toast = useToast();
  const router = useRouter();

  useEffect(() => {
    setApiErrorNotifier((message) => toast.error(message));
    setApiUnauthorizedHandler(() => router.replace(loginHref()));
    return () => {
      setApiErrorNotifier(null);
      setApiUnauthorizedHandler(null);
    };
  }, [toast, router]);

  useEffect(() => {
    const onRejection = (event: PromiseRejectionEvent) => {
      // Only API errors are the user's business. Anything else is a bug and is already in the console.
      if (event.reason instanceof ApiError) notifyApiError(event.reason);
    };
    window.addEventListener('unhandledrejection', onRejection);
    return () => window.removeEventListener('unhandledrejection', onRejection);
  }, []);

  return null;
}
