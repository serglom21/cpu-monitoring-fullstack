/**
 * In-memory todo store.
 *
 * Two-level hierarchy: top-level tasks (parentId: null) each own a flat list
 * of sub-tasks. No third level is allowed — the backend enforces this.
 *
 * `version` is a monotonic counter used for optimistic locking. Every
 * successful reorder bumps it. A client that submits a stale version gets a
 * 409 CONCURRENT_MODIFICATION error and must re-fetch before retrying.
 */

let version = 1;

// position is a zero-based integer within the parent scope.
// Positions are always kept gap-free (0, 1, 2, …) after each successful write.
const items = new Map([
  ['task-1', { id: 'task-1', text: 'Design system architecture',   parentId: null,     position: 0 }],
  ['task-2', { id: 'task-2', text: 'Implement authentication',      parentId: null,     position: 1 }],
  ['task-3', { id: 'task-3', text: 'Write integration tests',       parentId: null,     position: 2 }],
  ['task-4', { id: 'task-4', text: 'Performance optimisation',      parentId: null,     position: 3 }],
  ['task-5', { id: 'task-5', text: 'Security review',               parentId: null,     position: 4 }],

  ['sub-1-1', { id: 'sub-1-1', text: 'Define component API',        parentId: 'task-1', position: 0 }],
  ['sub-1-2', { id: 'sub-1-2', text: 'Stakeholder sign-off',        parentId: 'task-1', position: 1 }],
  ['sub-1-3', { id: 'sub-1-3', text: 'Update ADR doc',              parentId: 'task-1', position: 2 }],

  ['sub-2-1', { id: 'sub-2-1', text: 'OAuth2 provider setup',       parentId: 'task-2', position: 0 }],
  ['sub-2-2', { id: 'sub-2-2', text: 'Session token storage',       parentId: 'task-2', position: 1 }],
  ['sub-2-3', { id: 'sub-2-3', text: 'MFA flow',                    parentId: 'task-2', position: 2 }],

  ['sub-3-1', { id: 'sub-3-1', text: 'DB fixture setup',            parentId: 'task-3', position: 0 }],
  ['sub-3-2', { id: 'sub-3-2', text: 'API contract tests',          parentId: 'task-3', position: 1 }],

  ['sub-4-1', { id: 'sub-4-1', text: 'Profile slow endpoints',      parentId: 'task-4', position: 0 }],
  ['sub-4-2', { id: 'sub-4-2', text: 'Cache layer implementation',  parentId: 'task-4', position: 1 }],
  ['sub-4-3', { id: 'sub-4-3', text: 'Load test scenarios',         parentId: 'task-4', position: 2 }],

  ['sub-5-1', { id: 'sub-5-1', text: 'Dependency audit',            parentId: 'task-5', position: 0 }],
  ['sub-5-2', { id: 'sub-5-2', text: 'Penetration test report',     parentId: 'task-5', position: 1 }],
]);

function getVersion() {
  return version;
}

function bumpVersion() {
  version += 1;
  return version;
}

/** Returns all items as a flat array, sorted by (parentId, position). */
function getAll() {
  return [...items.values()].sort((a, b) => {
    const pa = a.parentId ?? '';
    const pb = b.parentId ?? '';
    if (pa !== pb) return pa < pb ? -1 : 1;
    return a.position - b.position;
  });
}

/** Returns items as a nested tree: parents with a `children` array. */
function getTree() {
  const parents = [];
  const childMap = new Map();

  for (const item of items.values()) {
    if (item.parentId === null) {
      parents.push({ ...item, children: [] });
    } else {
      if (!childMap.has(item.parentId)) childMap.set(item.parentId, []);
      childMap.get(item.parentId).push({ ...item });
    }
  }

  parents.sort((a, b) => a.position - b.position);

  for (const parent of parents) {
    const children = (childMap.get(parent.id) ?? []).sort((a, b) => a.position - b.position);
    parent.children = children;
  }

  return parents;
}

/**
 * Applies a reorder within a single level.
 * `parentId` — null for top level, a task id for children.
 * `orderedIds` — the complete ordered list of IDs at that level.
 */
function applyReorder(parentId, orderedIds) {
  orderedIds.forEach((id, idx) => {
    const item = items.get(id);
    if (item) items.set(id, { ...item, position: idx });
  });
}

function getItem(id) {
  return items.get(id);
}

module.exports = { getVersion, bumpVersion, getAll, getTree, applyReorder, getItem };
