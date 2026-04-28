/**
 * Sentry must be initialized before React renders anything.
 * browserTracingIntegration() automatically creates transactions for page
 * loads and navigations — custom spans we create in the app nest under those
 * transactions, forming a complete trace.
 *
 * Note: this project uses Vite, so env vars use the VITE_ prefix.
 * Set VITE_SENTRY_DSN in frontend/.env (see README for details).
 */
import * as Sentry from '@sentry/react';

Sentry.init({
  dsn: import.meta.env.VITE_SENTRY_DSN,
  environment: import.meta.env.MODE ?? 'development',

  integrations: [
    Sentry.browserTracingIntegration(),
    Sentry.replayIntegration({
      maskAllText: false,
      blockAllMedia: false,
    }),
  ],

  // Capture 100% of transactions so every demo click appears in Sentry
  tracesSampleRate: 1.0,

  // Session Replay: capture 10% of all sessions, 100% of sessions with errors
  replaysSessionSampleRate: 0.1,
  replaysOnErrorSampleRate: 1.0,

  // Allow trace headers to propagate to the backend — required for the
  // frontend → backend span stitching that produces the full trace waterfall
  tracePropagationTargets: [
    'localhost',
    /^https:\/\/api\./,
    /^\/api\//,
  ],
});

import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';

const root = ReactDOM.createRoot(document.getElementById('root'));
root.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
