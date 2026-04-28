/**
 * Validation and CPU-simulation helpers for the todo reorder workflow.
 *
 * Real reorder validation is expensive because it must:
 *   1. Walk the full tree to rebuild the adjacency map
 *   2. Hash each subtree to detect structural changes (integrity check)
 *   3. Verify the submitted order is a permutation of the current level
 *   4. Enforce the two-level maximum depth rule
 *
 * The crypto hashing loops here mirror that cost so Sentry's CPU profiler
 * captures a meaningful flame graph.
 */

const crypto = require('crypto');

/**
 * Hashes a tree node recursively. Used to build a per-subtree integrity
 * fingerprint — analogous to what a real system does to detect drift between
 * a client's cached state and the live tree.
 *
 * @param {object} node - { id, text, position, children? }
 * @param {number} depth - current recursion depth
 * @returns {string} sha256 hex digest
 */
function hashSubtree(node, depth = 0) {
  const childHashes = (node.children ?? []).map((c) => hashSubtree(c, depth + 1));
  const payload = JSON.stringify({
    id: node.id,
    text: node.text,
    position: node.position,
    depth,
    childHashes,
  });
  return crypto.createHash('sha256').update(payload).digest('hex');
}

/**
 * Walks the full tree and validates structural invariants.
 * Burns CPU proportional to nodeCount — expensive on large lists,
 * which is why reorders become laggy when the page has many nodes.
 *
 * @param {Array} tree - nested tree from store.getTree()
 * @returns {{ valid: boolean, violations: string[] }}
 */
function validateHierarchy(tree) {
  const violations = [];

  for (const parent of tree) {
    // Rule: top-level items must have no parentId
    if (parent.parentId !== null) {
      violations.push(`Item ${parent.id} has parentId but was placed at root`);
    }

    for (const child of parent.children ?? []) {
      // Rule: children must reference their parent
      if (child.parentId !== parent.id) {
        violations.push(`Child ${child.id} parentId mismatch: expected ${parent.id}`);
      }

      // Rule: no grandchildren allowed (max depth = 2)
      if ((child.children ?? []).length > 0) {
        violations.push(`Item ${child.id} has children — max depth is 2`);
      }

      // Burn CPU: hash each child subtree (simulates integrity check)
      hashSubtree(child);
    }

    // Burn CPU: hash each parent subtree — cost grows with tree width
    hashSubtree(parent);
  }

  // Extra pass: simulate the "full tree re-serialisation" that happens before
  // any write lock is acquired. Cost is O(n) in node count.
  const serialised = JSON.stringify(tree);
  crypto.createHash('sha256').update(serialised).digest('hex');

  return { valid: violations.length === 0, violations };
}

/**
 * Validates that `orderedIds` is an exact permutation of the IDs currently
 * at the given level (no additions, no deletions, no duplicates).
 *
 * @param {string|null} parentId - scope of the reorder
 * @param {string[]} orderedIds - submitted new order
 * @param {Array} allItems - flat item list from store
 * @returns {{ valid: boolean, error: string | null }}
 */
function validatePermutation(parentId, orderedIds, allItems) {
  const currentIds = new Set(
    allItems.filter((i) => i.parentId === parentId).map((i) => i.id)
  );

  if (orderedIds.length !== currentIds.size) {
    return {
      valid: false,
      error: `Expected ${currentIds.size} items, got ${orderedIds.length}`,
    };
  }

  const seen = new Set();
  for (const id of orderedIds) {
    if (!currentIds.has(id)) {
      return { valid: false, error: `Unknown item id: ${id}` };
    }
    if (seen.has(id)) {
      return { valid: false, error: `Duplicate item id: ${id}` };
    }
    seen.add(id);
  }

  return { valid: true, error: null };
}

/**
 * Simulates the CPU cost of recomputing positions for all affected items.
 * In a real DB-backed system this would be an UPDATE ... SET position = CASE
 * statement over many rows; here we hash-loop to produce the same CPU profile.
 *
 * @param {number} nodeCount - total items in the list
 */
function simulatePositionNormalisation(nodeCount) {
  let hash = crypto.randomBytes(16).toString('hex');
  const iterations = nodeCount * 80;
  for (let i = 0; i < iterations; i++) {
    hash = crypto.createHash('sha256').update(hash + i).digest('hex');
  }
  return hash;
}

module.exports = { validateHierarchy, validatePermutation, simulatePositionNormalisation };
