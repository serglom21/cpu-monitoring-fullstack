import React from 'react';
import * as Sentry from '@sentry/react';
import { useTodoList, useTodoReorder } from './hooks/useTodoReorder';
import TodoList from './components/TodoList';
import SystemHealth from './components/SystemHealth';

function App() {
  const { tree, version, nodeCount, loading, error, refetch } = useTodoList();
  const { reordering, lastError, submitReorder, clearError } = useTodoReorder({
    version,
    nodeCount,
    refetch,
  });

  return (
    <div style={styles.page}>
      <header style={styles.header}>
        <div style={styles.headerInner}>
          <div style={styles.brand}>
            <span style={styles.brandLogo}>☰</span>
            <div>
              <div style={styles.brandName}>Todo Reorder Demo</div>
              <div style={styles.brandSub}>Two-level hierarchy · Drag to reorder · Sentry instrumented</div>
            </div>
          </div>
          <div style={styles.meta}>
            <span style={styles.metaBadge}>v{version}</span>
            <span style={styles.metaBadge}>{nodeCount} nodes</span>
            <SentryBadge />
          </div>
        </div>
      </header>

      <main style={styles.main}>
        <div style={styles.layout}>
          <div style={styles.leftCol}>
            <div style={styles.card}>
              <div style={styles.cardHeader}>
                <h2 style={styles.cardTitle}>Task List</h2>
                <p style={styles.cardHint}>Drag items to reorder. Parent tasks and sub-tasks reorder independently.</p>
              </div>

              {loading && <p style={styles.loadingText}>Loading…</p>}
              {error && <p style={styles.errorText}>{error}</p>}

              {!loading && !error && (
                <TodoList
                  tree={tree}
                  reordering={reordering}
                  onReorder={submitReorder}
                  lastError={lastError}
                  onClearError={clearError}
                />
              )}
            </div>
          </div>

          <div style={styles.rightCol}>
            <SystemHealth />
            <InstrumentationGuide />
          </div>
        </div>
      </main>
    </div>
  );
}

function SentryBadge() {
  return (
    <div style={badge.wrap}>
      <div style={badge.dot} />
      <span style={badge.text}>Sentry Active</span>
    </div>
  );
}

function InstrumentationGuide() {
  const spans = [
    { op: 'todo.reorder',                  label: 'Root — full reorder workflow' },
    { op: 'todo.reorder.fetch',             label: 'Fetch current list state' },
    { op: 'todo.reorder.conflict_check',    label: 'Optimistic lock / version check' },
    { op: 'todo.reorder.validate_permutation', label: 'Submitted IDs = exact set check' },
    { op: 'todo.reorder.validate_hierarchy', label: 'Full tree walk + hash (CPU spike)' },
    { op: 'todo.reorder.normalise',         label: 'Recompute gap-free positions' },
    { op: 'todo.reorder.persist',           label: 'Write new order + bump version' },
    { op: 'ui.todo.drag',                   label: 'Frontend drag → API round-trip' },
    { op: 'ui.todo.render',                 label: 'React re-render after success' },
  ];

  return (
    <div style={guide.card}>
      <h3 style={guide.heading}>Captured Spans</h3>
      <ul style={guide.list}>
        {spans.map(({ op, label }) => (
          <li key={op} style={guide.item}>
            <code style={guide.op}>{op}</code>
            <span style={guide.label}>{label}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

const styles = {
  page: { display: 'flex', flexDirection: 'column', minHeight: '100vh', background: '#f5f7fa' },
  header: { background: '#1a1a2e', color: '#fff', padding: '14px 0' },
  headerInner: {
    maxWidth: 1100, margin: '0 auto', padding: '0 24px',
    display: 'flex', justifyContent: 'space-between', alignItems: 'center',
  },
  brand: { display: 'flex', alignItems: 'center', gap: 14 },
  brandLogo: { fontSize: 26 },
  brandName: { fontSize: 17, fontWeight: 700 },
  brandSub: { fontSize: 12, color: '#8892b0', marginTop: 2 },
  meta: { display: 'flex', alignItems: 'center', gap: 8 },
  metaBadge: {
    fontSize: 11, background: 'rgba(255,255,255,0.1)', color: '#8892b0',
    borderRadius: 12, padding: '3px 10px', fontFamily: 'monospace',
  },
  main: { flex: 1, padding: '28px 24px' },
  layout: {
    maxWidth: 1100, margin: '0 auto',
    display: 'grid', gridTemplateColumns: '1fr 340px', gap: 24, alignItems: 'start',
  },
  leftCol: {},
  rightCol: { display: 'flex', flexDirection: 'column', gap: 18 },
  card: {
    background: '#fff', borderRadius: 12, padding: 24,
    boxShadow: '0 2px 12px rgba(0,0,0,0.07)',
  },
  cardHeader: { marginBottom: 16 },
  cardTitle: { fontSize: 17, fontWeight: 700, color: '#1a1a2e', marginBottom: 4 },
  cardHint: { fontSize: 12, color: '#888' },
  loadingText: { color: '#aaa', textAlign: 'center', padding: 24 },
  errorText: { color: '#e05252', textAlign: 'center', padding: 24 },
};

const badge = {
  wrap: {
    display: 'flex', alignItems: 'center', gap: 6,
    background: 'rgba(74,108,247,0.15)', border: '1px solid rgba(74,108,247,0.3)',
    borderRadius: 20, padding: '4px 12px',
  },
  dot: { width: 7, height: 7, background: '#4a6cf7', borderRadius: '50%' },
  text: { fontSize: 11, color: '#8892b0', fontWeight: 500 },
};

const guide = {
  card: { background: '#1a1a2e', borderRadius: 12, padding: 18, color: '#8892b0' },
  heading: { fontSize: 12, fontWeight: 600, color: '#cdd6f4', marginBottom: 12, textTransform: 'uppercase', letterSpacing: 0.5 },
  list: { listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 8 },
  item: { display: 'flex', flexDirection: 'column', gap: 2 },
  op: {
    fontSize: 10, background: 'rgba(74,108,247,0.15)', color: '#7aa2f7',
    borderRadius: 3, padding: '1px 5px', fontFamily: 'monospace', display: 'inline-block',
  },
  label: { fontSize: 11, paddingLeft: 2 },
};

export default Sentry.withErrorBoundary(App, {
  fallback: <div style={{ padding: 40, textAlign: 'center' }}><h2>Something went wrong</h2><p>Reported to Sentry.</p></div>,
});
