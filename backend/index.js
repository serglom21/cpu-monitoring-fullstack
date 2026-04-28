require('dotenv').config();

const Sentry = require('@sentry/node');
const { nodeProfilingIntegration } = require('@sentry/profiling-node');

Sentry.init({
  dsn: process.env.SENTRY_DSN,
  environment: process.env.NODE_ENV ?? 'development',
  tracesSampleRate: 1.0,
  profilesSampleRate: 1.0,
  integrations: [nodeProfilingIntegration()],
});

const express = require('express');
const cors = require('cors');
const { getSystemCpuInfo, getMemoryUsageMb } = require('./utils/cpu');
const todosRouter = require('./routes/todos');

const app = express();
const PORT = process.env.PORT ?? 3001;

app.use(
  cors({
    origin: [
      'http://localhost:5173',
      'http://localhost:3000',
      process.env.FRONTEND_ORIGIN,
    ].filter(Boolean),
    // sentry-trace + baggage headers are required for distributed tracing —
    // without them the frontend and backend spans appear as separate traces
    allowedHeaders: ['Content-Type', 'Authorization', 'sentry-trace', 'baggage'],
  })
);

app.use(express.json());

app.get('/api/health', (req, res) => {
  const cpu = getSystemCpuInfo();
  const mem = getMemoryUsageMb();

  Sentry.metrics.gauge('system.cpu_usage_pct', cpu.busyPct, {
    attributes: { endpoint: '/api/health' },
  });
  Sentry.metrics.gauge('system.memory_used_mb', mem.heapUsedMb, {
    attributes: { endpoint: '/api/health' },
  });

  res.json({ status: 'ok', cpu, memory: mem, uptime: process.uptime(), timestamp: new Date().toISOString() });
});

app.use('/api', todosRouter);

Sentry.setupExpressErrorHandler(app);

app.use((err, req, res, _next) => {
  console.error('[unhandled error]', err);
  res.status(500).json({ error: 'Internal server error' });
});

app.listen(PORT, () => {
  console.log(`Backend running on http://localhost:${PORT}`);
  console.log(`Sentry DSN configured: ${!!process.env.SENTRY_DSN}`);
});

module.exports = app;
