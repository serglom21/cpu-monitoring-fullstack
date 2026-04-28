/**
 * TodoList — renders the two-level hierarchy with drag-to-reorder.
 *
 * Drag rules (enforced client-side; server validates again):
 *   - A parent task can only be dropped among other parent tasks.
 *   - A child task can only be dropped among siblings of the same parent.
 *   - Cross-level drops are blocked and show a visual warning.
 *
 * When a drop lands, the hook calls POST /api/todos/reorder with the new
 * orderedIds array. The server validates hierarchy + version and either
 * confirms the reorder or returns a 409 CONCURRENT_MODIFICATION error.
 */

import React, { useState, useRef } from 'react';

export default function TodoList({ tree, reordering, onReorder, lastError, onClearError }) {
  // dragState tracks which item is being dragged and where it would land.
  const [dragState, setDragState] = useState(null);
  // { draggedId, draggedParentId, overId, position: 'before'|'after' }

  const dragCounter = useRef(0); // tracks nested dragenter/dragleave to avoid flicker

  function handleDragStart(e, item, parentId) {
    e.dataTransfer.effectAllowed = 'move';
    setDragState({ draggedId: item.id, draggedParentId: parentId, overId: null, position: null });
    dragCounter.current = 0;
  }

  function handleDragOver(e, item, parentId) {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (!dragState) return;

    // Block cross-level drops
    if (dragState.draggedParentId !== parentId) return;

    const rect = e.currentTarget.getBoundingClientRect();
    const midY = rect.top + rect.height / 2;
    const position = e.clientY < midY ? 'before' : 'after';

    setDragState((prev) => ({ ...prev, overId: item.id, position }));
  }

  function handleDragEnd() {
    setDragState(null);
  }

  function handleDrop(e, item, parentId) {
    e.preventDefault();
    if (!dragState || dragState.draggedParentId !== parentId) {
      setDragState(null);
      return;
    }

    const { draggedId, overId, position } = dragState;
    if (!overId || draggedId === overId) {
      setDragState(null);
      return;
    }

    // Build the new order for this level
    const siblings =
      parentId === null
        ? tree.map((t) => t.id)
        : (tree.find((t) => t.id === parentId)?.children ?? []).map((c) => c.id);

    const withoutDragged = siblings.filter((id) => id !== draggedId);
    const targetIdx = withoutDragged.indexOf(overId);
    const insertAt = position === 'before' ? targetIdx : targetIdx + 1;
    const newOrder = [...withoutDragged.slice(0, insertAt), draggedId, ...withoutDragged.slice(insertAt)];

    setDragState(null);
    onReorder({ parentId, orderedIds: newOrder });
  }

  const isDropTarget = (id) => dragState?.overId === id;
  const dropPosition = (id) => (isDropTarget(id) ? dragState.position : null);

  return (
    <div style={styles.container}>
      {lastError && (
        <div style={lastError.type === 'conflict' ? styles.conflictBanner : styles.errorBanner}>
          <span style={styles.bannerIcon}>{lastError.type === 'conflict' ? '⚡' : '⚠'}</span>
          <span style={styles.bannerText}>{lastError.message}</span>
          <button style={styles.dismissBtn} onClick={onClearError}>✕</button>
        </div>
      )}

      {reordering && <div style={styles.reorderingBar}>Saving new order…</div>}

      <ul style={styles.list}>
        {tree.map((parent) => (
          <React.Fragment key={parent.id}>
            {dropPosition(parent.id) === 'before' && <DropLine />}
            <li
              style={{
                ...styles.parentItem,
                opacity: dragState?.draggedId === parent.id ? 0.4 : 1,
              }}
              draggable
              onDragStart={(e) => handleDragStart(e, parent, null)}
              onDragOver={(e) => handleDragOver(e, parent, null)}
              onDragEnd={handleDragEnd}
              onDrop={(e) => handleDrop(e, parent, null)}
            >
              <span style={styles.dragHandle} title="Drag to reorder">⠿</span>
              <span style={styles.parentLabel}>{parent.text}</span>
              <span style={styles.childCount}>{parent.children?.length ?? 0}</span>
            </li>
            {dropPosition(parent.id) === 'after' && <DropLine />}

            {/* Children of this parent */}
            {(parent.children ?? []).length > 0 && (
              <ul style={styles.childList}>
                {parent.children.map((child) => (
                  <React.Fragment key={child.id}>
                    {dropPosition(child.id) === 'before' && <DropLine indent />}
                    <li
                      style={{
                        ...styles.childItem,
                        opacity: dragState?.draggedId === child.id ? 0.4 : 1,
                      }}
                      draggable
                      onDragStart={(e) => handleDragStart(e, child, parent.id)}
                      onDragOver={(e) => handleDragOver(e, child, parent.id)}
                      onDragEnd={handleDragEnd}
                      onDrop={(e) => handleDrop(e, child, parent.id)}
                    >
                      <span style={styles.dragHandle} title="Drag to reorder">⠿</span>
                      <span style={styles.childLabel}>{child.text}</span>
                    </li>
                    {dropPosition(child.id) === 'after' && <DropLine indent />}
                  </React.Fragment>
                ))}
              </ul>
            )}
          </React.Fragment>
        ))}
      </ul>

      {dragState && dragState.draggedParentId !== (dragState.overId ? getParentId(tree, dragState.overId) : dragState.draggedParentId) && (
        <div style={styles.crossLevelWarning}>
          Can't move across levels — drop within the same group
        </div>
      )}
    </div>
  );
}

function DropLine({ indent }) {
  return (
    <div style={{
      height: 2,
      background: '#4a6cf7',
      borderRadius: 1,
      margin: indent ? '1px 0 1px 32px' : '1px 0',
      boxShadow: '0 0 4px #4a6cf7aa',
    }} />
  );
}

function getParentId(tree, itemId) {
  for (const parent of tree) {
    if (parent.id === itemId) return null;
    for (const child of parent.children ?? []) {
      if (child.id === itemId) return parent.id;
    }
  }
  return undefined;
}

const styles = {
  container: { width: '100%' },
  list: { listStyle: 'none', padding: 0, margin: 0 },
  childList: { listStyle: 'none', padding: 0, margin: 0 },
  parentItem: {
    display: 'flex',
    alignItems: 'center',
    gap: 10,
    padding: '10px 14px',
    background: '#fff',
    borderRadius: 8,
    marginBottom: 4,
    border: '1px solid #e8eaf0',
    cursor: 'grab',
    userSelect: 'none',
    transition: 'box-shadow 0.15s',
    boxShadow: '0 1px 3px rgba(0,0,0,0.06)',
  },
  childItem: {
    display: 'flex',
    alignItems: 'center',
    gap: 10,
    padding: '8px 14px 8px 32px',
    background: '#f8f9fc',
    borderRadius: 6,
    marginBottom: 3,
    border: '1px solid #eef0f5',
    cursor: 'grab',
    userSelect: 'none',
    transition: 'box-shadow 0.15s',
  },
  dragHandle: {
    color: '#c0c4d0',
    fontSize: 16,
    cursor: 'grab',
    flexShrink: 0,
  },
  parentLabel: { fontSize: 14, fontWeight: 600, color: '#1a1a2e', flex: 1 },
  childLabel: { fontSize: 13, color: '#444', flex: 1 },
  childCount: {
    fontSize: 11,
    background: '#eef0f5',
    color: '#888',
    borderRadius: 10,
    padding: '2px 7px',
    fontWeight: 500,
  },
  conflictBanner: {
    display: 'flex',
    alignItems: 'center',
    gap: 10,
    padding: '10px 14px',
    background: '#fff8e6',
    border: '1px solid #f59e0b',
    borderRadius: 8,
    marginBottom: 12,
  },
  errorBanner: {
    display: 'flex',
    alignItems: 'center',
    gap: 10,
    padding: '10px 14px',
    background: '#fff0f0',
    border: '1px solid #e05252',
    borderRadius: 8,
    marginBottom: 12,
  },
  bannerIcon: { fontSize: 16, flexShrink: 0 },
  bannerText: { fontSize: 13, flex: 1, color: '#333' },
  dismissBtn: {
    background: 'none',
    border: 'none',
    cursor: 'pointer',
    color: '#888',
    fontSize: 14,
    padding: '0 4px',
  },
  reorderingBar: {
    fontSize: 12,
    color: '#4a6cf7',
    padding: '6px 14px',
    background: '#f0f4ff',
    borderRadius: 6,
    marginBottom: 8,
    textAlign: 'center',
  },
  crossLevelWarning: {
    fontSize: 12,
    color: '#e05252',
    padding: '6px 10px',
    background: '#fff0f0',
    borderRadius: 6,
    marginTop: 8,
    textAlign: 'center',
  },
};
