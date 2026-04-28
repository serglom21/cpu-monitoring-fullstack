/**
 * useTodoReorder — manages the todo list state and wraps every API call
 * with Sentry spans and metrics.
 *
 * State machine:
 *   idle → loading (on reorder submit)
 *   loading → idle (success or conflict/error)
 *
 * On CONCURRENT_MODIFICATION (409) the hook automatically re-fetches the
 * list so the UI always reflects the latest server state.
 */

import { useState, useEffect, useCallback } from 'react';
import * as Sentry from '@sentry/react';

const API_BASE = '/api';

export function useTodoList() {
  const [tree, setTree]       = useState([]);
  const [version, setVersion] = useState(0);
  const [nodeCount, setNodeCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError]     = useState(null);

  const fetchTodos = useCallback(async () => {
    try {
      const res = await fetch(`${API_BASE}/todos`);
      const data = await res.json();
      setTree(data.tree);
      setVersion(data.version);
      setNodeCount(data.nodeCount);
    } catch (err) {
      setError('Failed to load todo list');
      Sentry.captureException(err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchTodos(); }, [fetchTodos]);

  return { tree, version, nodeCount, loading, error, refetch: fetchTodos, setTree, setVersion };
}

export function useTodoReorder({ version, nodeCount, refetch }) {
  const [reordering, setReordering] = useState(false);
  const [lastError, setLastError]   = useState(null);
  const [lastResult, setLastResult] = useState(null);

  const submitReorder = useCallback(async ({ parentId, orderedIds }) => {
    setReordering(true);
    setLastError(null);

    // Track every reorder interaction — useful for funnel analysis
    Sentry.metrics.increment('todo.reorder.interaction', 1, {
      attributes: { level: parentId ? 'child' : 'root', page_route: window.location.pathname },
    });

    const interactionStart = performance.now();

    let outcome = null;

    await Sentry.startSpan(
      {
        name: 'Drag Reorder',
        op: 'ui.todo.drag',
        attributes: {
          parent_id: parentId ?? 'root',
          item_count: orderedIds.length,
          node_count: nodeCount,
          page_route: window.location.pathname,
        },
      },
      async (dragSpan) => {
        try {
          const res = await fetch(`${API_BASE}/todos/reorder`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ parentId, orderedIds, version }),
          });

          const data = await res.json();
          const durationMs = Math.round(performance.now() - interactionStart);

          dragSpan.setAttribute('duration_ms', durationMs);
          dragSpan.setAttribute('success', data.success);
          dragSpan.setAttribute('error_code', data.code ?? '');

          Sentry.metrics.distribution('todo.reorder.ui_duration', durationMs, {
            unit: 'millisecond',
            attributes: { level: parentId ? 'child' : 'root', success: String(data.success) },
          });

          if (!data.success) {
            if (data.code === 'CONCURRENT_MODIFICATION') {
              // Stale version — re-fetch silently and notify the user
              await refetch();
              outcome = { type: 'conflict', message: data.error };
              setLastError({ type: 'conflict', message: data.error });
            } else {
              outcome = { type: 'error', message: data.error };
              setLastError({ type: 'error', message: data.error });
              Sentry.captureException(new Error(data.error));
            }
          } else {
            // Measure React render time after a successful reorder
            await Sentry.startSpan(
              {
                name: 'Render Todo List',
                op: 'ui.todo.render',
                attributes: { node_count: nodeCount, new_version: data.version },
              },
              async (renderSpan) => {
                const renderStart = performance.now();
                // refetch triggers a re-render with the new tree from server
                await refetch();
                await new Promise((r) => requestAnimationFrame(r));
                const renderTimeMs = Math.round(performance.now() - renderStart);

                renderSpan.setAttribute('render_time_ms', renderTimeMs);

                Sentry.metrics.distribution('todo.render_duration', renderTimeMs, {
                  unit: 'millisecond',
                  attributes: { node_count: String(nodeCount) },
                });
              }
            );
            outcome = { type: 'success', version: data.version, durationMs };
            setLastResult(outcome);
          }
        } catch (err) {
          const durationMs = Math.round(performance.now() - interactionStart);
          dragSpan.setAttribute('duration_ms', durationMs);
          dragSpan.setAttribute('success', false);
          dragSpan.setAttribute('error_code', 'network_error');

          Sentry.captureException(err);
          setLastError({ type: 'error', message: err.message });
        }
      }
    );

    setReordering(false);
    return outcome;
  }, [version, nodeCount, refetch]);

  const clearError = useCallback(() => setLastError(null), []);

  return { reordering, lastError, lastResult, submitReorder, clearError };
}
