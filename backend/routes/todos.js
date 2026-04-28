/**
 * Todo list routes — GET /api/todos and POST /api/todos/reorder.
 *
 * The reorder endpoint is where all the interesting instrumentation lives.
 * Every validation step is wrapped in its own Sentry span so the trace
 * waterfall shows exactly where time is spent — and whether a given slowdown
 * was conflict detection, hierarchy validation, or position normalisation.
 */

const express = require('express');
const Sentry = require('@sentry/node');
const store = require('../store/todos');
const { validateHierarchy, validatePermutation, simulatePositionNormalisation } = require('../utils/validate');
const { getProcessCpuMs, getMemoryUsageMb } = require('../utils/cpu');

const router = express.Router();

// ── GET /api/todos ─────────────────────────────────────────────────────────
// Returns the full nested tree plus the current version for optimistic locking.

router.get('/todos', (req, res) => {
  const tree = store.getTree();
  const allItems = store.getAll();

  Sentry.metrics.gauge('todo.list.node_count', allItems.length, {
    attributes: { endpoint: '/api/todos' },
  });

  res.json({
    version: store.getVersion(),
    nodeCount: allItems.length,
    tree,
  });
});

// ── POST /api/todos/reorder ────────────────────────────────────────────────
// Body: { parentId: null | string, orderedIds: string[], version: number }
//
// parentId=null reorders top-level tasks.
// parentId="task-1" reorders the children of task-1.
// version must match the store's current version (optimistic locking).

router.post('/todos/reorder', async (req, res) => {
  const { parentId = null, orderedIds, version: clientVersion } = req.body;

  if (!Array.isArray(orderedIds) || orderedIds.length === 0) {
    return res.status(400).json({ error: 'orderedIds must be a non-empty array' });
  }
  if (typeof clientVersion !== 'number') {
    return res.status(400).json({ error: 'version (number) is required' });
  }

  const requestStart = Date.now();
  const allItems = store.getAll();
  const nodeCount = allItems.length;

  try {
    const result = await Sentry.startSpan(
      {
        name: 'Reorder Todo List',
        op: 'todo.reorder',
        attributes: {
          parent_id: parentId ?? 'root',
          item_count: orderedIds.length,
          node_count: nodeCount,
          submitted_version: clientVersion,
        },
      },
      async () => {
        Sentry.setMeasurement('node_count', nodeCount, 'none');

        // ── Step 1: Fetch current state ──────────────────────────────────
        const fetchResult = await Sentry.startSpan(
          {
            name: 'Fetch Current State',
            op: 'todo.reorder.fetch',
            attributes: { parent_id: parentId ?? 'root' },
          },
          async (span) => {
            const cpuBefore = getProcessCpuMs();
            const currentVersion = store.getVersion();
            const tree = store.getTree();
            const cpuAfter = getProcessCpuMs();

            const fetchCpuDelta = parseFloat((cpuAfter - cpuBefore).toFixed(3));
            span.setAttribute('current_version', currentVersion);
            span.setAttribute('node_count', nodeCount);
            span.setAttribute('cpu_delta_ms', fetchCpuDelta);
            Sentry.setMeasurement('cpu_ms_fetch', fetchCpuDelta, 'millisecond');

            return { currentVersion, tree };
          }
        );

        // ── Step 2: Conflict check (optimistic locking) ──────────────────
        // If another client wrote between when this client read and now,
        // reject and force a re-fetch. This is the primary source of errors
        // in the concurrent reordering scenario.
        await Sentry.startSpan(
          {
            name: 'Check Concurrent Modification',
            op: 'todo.reorder.conflict_check',
            attributes: {
              submitted_version: clientVersion,
              current_version: fetchResult.currentVersion,
            },
          },
          async (span) => {
            const cpuBefore = getProcessCpuMs();

            // Simulate a ~12 % chance of a concurrent write having happened
            // (another user reordered between the client's GET and this POST)
            const simulatedConflict = Math.random() < 0.12;
            const conflictDetected =
              clientVersion !== fetchResult.currentVersion || simulatedConflict;

            const cpuAfter = getProcessCpuMs();

            const conflictCpuDelta = parseFloat((cpuAfter - cpuBefore).toFixed(3));
            span.setAttribute('conflict_detected', conflictDetected);
            span.setAttribute('cpu_delta_ms', conflictCpuDelta);
            Sentry.setMeasurement('cpu_ms_conflict', conflictCpuDelta, 'millisecond');

            if (conflictDetected) {
              Sentry.metrics.increment('todo.reorder.conflict', 1, {
                attributes: { parent_id: parentId ?? 'root' },
              });
              throw Object.assign(
                new Error(
                  `Concurrent modification detected. Current version is ${fetchResult.currentVersion}, ` +
                  `you submitted ${clientVersion}. Re-fetch the list and try again.`
                ),
                { code: 'CONCURRENT_MODIFICATION', currentVersion: fetchResult.currentVersion }
              );
            }
          }
        );

        // ── Step 3: Validate permutation ─────────────────────────────────
        // The submitted orderedIds must be an exact permutation of the
        // current IDs at this level — no additions or deletions allowed.
        await Sentry.startSpan(
          {
            name: 'Validate Permutation',
            op: 'todo.reorder.validate_permutation',
            attributes: { parent_id: parentId ?? 'root', submitted_count: orderedIds.length },
          },
          async (span) => {
            const cpuBefore = getProcessCpuMs();
            const { valid, error } = validatePermutation(parentId, orderedIds, allItems);
            const cpuAfter = getProcessCpuMs();

            const permCpuDelta = parseFloat((cpuAfter - cpuBefore).toFixed(3));
            span.setAttribute('valid', valid);
            span.setAttribute('cpu_delta_ms', permCpuDelta);
            Sentry.setMeasurement('cpu_ms_perm_check', permCpuDelta, 'millisecond');

            if (!valid) {
              throw Object.assign(new Error(`Permutation validation failed: ${error}`), {
                code: 'INVALID_PERMUTATION',
              });
            }
          }
        );

        // ── Step 4: Validate hierarchy ────────────────────────────────────
        // Walk the full tree to ensure the reorder doesn't break the
        // two-level invariant. This is the most CPU-intensive step —
        // it scales with total node count, not just the reordered level.
        const hierarchyResult = await Sentry.startSpan(
          {
            name: 'Validate Hierarchy',
            op: 'todo.reorder.validate_hierarchy',
            attributes: { node_count: nodeCount },
          },
          async (span) => {
            const cpuBefore = getProcessCpuMs();
            const memBefore = getMemoryUsageMb();

            const { valid, violations } = validateHierarchy(fetchResult.tree);

            const cpuAfter = getProcessCpuMs();
            const cpuDelta = parseFloat((cpuAfter - cpuBefore).toFixed(3));

            span.setAttribute('valid', valid);
            span.setAttribute('violations_found', violations.length);
            span.setAttribute('cpu_delta_ms', cpuDelta);
            Sentry.setMeasurement('cpu_ms_validate', cpuDelta, 'millisecond');

            // CPU gauge: this is the metric that reveals why reorders are slow
            Sentry.metrics.gauge('system.cpu_usage_pct', cpuDelta, {
              attributes: { endpoint: '/api/todos/reorder', step: 'validate_hierarchy' },
            });
            Sentry.metrics.gauge('system.memory_used_mb', memBefore.heapUsedMb, {
              attributes: { endpoint: '/api/todos/reorder' },
            });
            Sentry.metrics.distribution('todo.reorder.cpu_delta', cpuDelta, {
              unit: 'millisecond',
              attributes: { step: 'validate_hierarchy', node_count: String(nodeCount) },
            });

            if (!valid) {
              Sentry.metrics.increment('todo.reorder.hierarchy_violation', violations.length, {
                attributes: { parent_id: parentId ?? 'root' },
              });
              throw Object.assign(
                new Error(`Hierarchy validation failed: ${violations[0]}`),
                { code: 'HIERARCHY_VIOLATION', violations }
              );
            }

            return { cpuDelta, memMb: memBefore.heapUsedMb };
          }
        );

        // ── Step 5: Normalise positions ────────────────────────────────────
        // Recompute gap-free integer positions for all affected items.
        // In a DB-backed system this would be an expensive multi-row UPDATE.
        await Sentry.startSpan(
          {
            name: 'Normalise Positions',
            op: 'todo.reorder.normalise',
            attributes: { parent_id: parentId ?? 'root', item_count: orderedIds.length },
          },
          async (span) => {
            const cpuBefore = getProcessCpuMs();
            simulatePositionNormalisation(nodeCount);
            const cpuAfter = getProcessCpuMs();
            const cpuDelta = parseFloat((cpuAfter - cpuBefore).toFixed(3));

            span.setAttribute('cpu_delta_ms', cpuDelta);
            Sentry.setMeasurement('cpu_ms_normalise', cpuDelta, 'millisecond');

            Sentry.metrics.distribution('todo.reorder.cpu_delta', cpuDelta, {
              unit: 'millisecond',
              attributes: { step: 'normalise_positions', node_count: String(nodeCount) },
            });
          }
        );

        // ── Step 6: Persist ────────────────────────────────────────────────
        const persistResult = await Sentry.startSpan(
          {
            name: 'Persist Reorder',
            op: 'todo.reorder.persist',
            attributes: { parent_id: parentId ?? 'root', item_count: orderedIds.length },
          },
          async (span) => {
            const cpuBefore = getProcessCpuMs();
            store.applyReorder(parentId, orderedIds);
            const newVersion = store.bumpVersion();
            const cpuAfter = getProcessCpuMs();

            const persistCpuDelta = parseFloat((cpuAfter - cpuBefore).toFixed(3));
            span.setAttribute('new_version', newVersion);
            span.setAttribute('cpu_delta_ms', persistCpuDelta);
            Sentry.setMeasurement('cpu_ms_persist', persistCpuDelta, 'millisecond');

            return { newVersion };
          }
        );

        return { persistResult, hierarchyResult };
      }
    );

    const durationMs = Date.now() - requestStart;

    Sentry.metrics.distribution('todo.reorder.duration', durationMs, {
      unit: 'millisecond',
      attributes: {
        parent_id: parentId ?? 'root',
        node_count: String(nodeCount),
        item_count: String(orderedIds.length),
      },
    });

    Sentry.metrics.increment('todo.reorder.completed', 1, {
      attributes: { success: 'true', failure_reason: '' },
    });

    Sentry.metrics.gauge('todo.list.node_count', nodeCount, {
      attributes: { endpoint: '/api/todos/reorder' },
    });

    return res.json({
      success: true,
      version: result.persistResult.newVersion,
      durationMs,
      tree: store.getTree(),
    });

  } catch (err) {
    const durationMs = Date.now() - requestStart;
    const failureReason = err.code ?? 'unknown_error';

    Sentry.metrics.increment('todo.reorder.completed', 1, {
      attributes: { success: 'false', failure_reason: failureReason },
    });

    Sentry.metrics.distribution('todo.reorder.duration', durationMs, {
      unit: 'millisecond',
      attributes: {
        parent_id: parentId ?? 'root',
        node_count: String(nodeCount),
        failure_reason: failureReason,
      },
    });

    if (err.code !== 'CONCURRENT_MODIFICATION') {
      Sentry.captureException(err);
    }

    const status = err.code === 'CONCURRENT_MODIFICATION' ? 409 : 422;
    return res.status(status).json({
      success: false,
      error: err.message,
      code: err.code,
      currentVersion: err.currentVersion,
      durationMs,
    });
  }
});

module.exports = router;
