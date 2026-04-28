import React, { useState, useEffect } from 'react';

const POLL_INTERVAL_MS = 3000;

export default function SystemHealth() {
  const [health, setHealth] = useState(null);
  const [lastUpdated, setLastUpdated] = useState(null);

  useEffect(() => {
    let cancelled = false;

    async function poll() {
      try {
        const res = await fetch('/api/health');
        if (!res.ok) return;
        const data = await res.json();
        if (!cancelled) {
          setHealth(data);
          setLastUpdated(new Date());
        }
      } catch {
        // silently ignore poll failures — the gauge just stops updating
      }
    }

    poll();
    const interval = setInterval(poll, POLL_INTERVAL_MS);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, []);

  return (
    <div style={styles.card}>
      <div style={styles.header}>
        <h3 style={styles.heading}>System Health</h3>
        {lastUpdated && (
          <span style={styles.updated}>
            Updated {lastUpdated.toLocaleTimeString()}
          </span>
        )}
      </div>

      {health ? (
        <div style={styles.gaugeGrid}>
          <GaugeItem
            label="CPU Busy"
            value={health.cpu.busyPct}
            max={100}
            unit="%"
            warningThreshold={70}
            criticalThreshold={90}
          />
          <GaugeItem
            label="Heap Used"
            value={health.memory.heapUsedMb}
            max={health.memory.heapTotalMb}
            unit=" MB"
            warningThreshold={health.memory.heapTotalMb * 0.7}
            criticalThreshold={health.memory.heapTotalMb * 0.9}
          />
          <StatItem label="CPU Cores" value={health.cpu.cores} />
          <StatItem label="RSS" value={`${health.memory.rssMb} MB`} />
          <StatItem label="Uptime" value={formatUptime(health.uptime)} />
          <StatItem label="CPU Model" value={truncate(health.cpu.model, 24)} small />
        </div>
      ) : (
        <p style={styles.loading}>Connecting to backend…</p>
      )}

      <p style={styles.hint}>
        These gauges are backed by <code>Sentry.metrics.gauge()</code> calls — visible
        in Sentry's Metrics explorer as <code>system.cpu_usage_pct</code> and{' '}
        <code>system.memory_used_mb</code>.
      </p>
    </div>
  );
}

function GaugeItem({ label, value, max, unit, warningThreshold, criticalThreshold }) {
  const pct = Math.min(100, (value / max) * 100);
  const color =
    value >= criticalThreshold ? '#e05252' :
    value >= warningThreshold ? '#f59e0b' :
    '#2ea85c';

  return (
    <div style={styles.gaugeItem}>
      <div style={styles.gaugeHeader}>
        <span style={styles.gaugeLabel}>{label}</span>
        <span style={{ ...styles.gaugeValue, color }}>
          {typeof value === 'number' ? value.toFixed(1) : value}{unit}
        </span>
      </div>
      <div style={styles.gaugeTrack}>
        <div
          style={{
            ...styles.gaugeFill,
            width: `${pct}%`,
            background: color,
            transition: 'width 0.4s ease, background 0.4s ease',
          }}
        />
      </div>
    </div>
  );
}

function StatItem({ label, value, small }) {
  return (
    <div style={styles.statItem}>
      <span style={styles.statLabel}>{label}</span>
      <span style={{ ...styles.statValue, fontSize: small ? 11 : 13 }}>{value}</span>
    </div>
  );
}

function formatUptime(seconds) {
  if (seconds < 60) return `${Math.floor(seconds)}s`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ${Math.floor(seconds % 60)}s`;
  return `${Math.floor(seconds / 3600)}h ${Math.floor((seconds % 3600) / 60)}m`;
}

function truncate(str, len) {
  return str && str.length > len ? str.slice(0, len) + '…' : str;
}

const styles = {
  card: {
    background: '#fff',
    borderRadius: 12,
    padding: 24,
    boxShadow: '0 2px 12px rgba(0,0,0,0.08)',
    maxWidth: 620,
    width: '100%',
    display: 'flex',
    flexDirection: 'column',
    gap: 16,
  },
  header: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'baseline',
  },
  heading: { fontSize: 16, fontWeight: 600, color: '#1a1a2e' },
  updated: { fontSize: 11, color: '#aaa' },
  gaugeGrid: { display: 'flex', flexDirection: 'column', gap: 12 },
  gaugeItem: { display: 'flex', flexDirection: 'column', gap: 5 },
  gaugeHeader: { display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' },
  gaugeLabel: { fontSize: 13, color: '#555' },
  gaugeValue: { fontSize: 13, fontWeight: 700 },
  gaugeTrack: {
    height: 8,
    background: '#f0f0f0',
    borderRadius: 4,
    overflow: 'hidden',
  },
  gaugeFill: { height: '100%', borderRadius: 4 },
  statItem: {
    display: 'flex',
    justifyContent: 'space-between',
    padding: '4px 0',
    borderBottom: '1px solid #f0f0f0',
  },
  statLabel: { fontSize: 13, color: '#555' },
  statValue: { fontWeight: 500, color: '#1a1a2e', fontFamily: 'monospace' },
  loading: { color: '#aaa', fontSize: 13, textAlign: 'center' },
  hint: {
    fontSize: 11,
    color: '#aaa',
    lineHeight: 1.5,
    borderTop: '1px solid #f0f0f0',
    paddingTop: 12,
  },
};
