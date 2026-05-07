// ============================================================
// DSS PLM — BomTree.jsx  (recursive BOM tree with keyboard nav)
// ============================================================
import React, { useState, useRef, useCallback, useEffect } from 'react';
import { bomAPI } from '../../../services/api';
import { useToast } from '../../../context/ToastContext';
import { useAuth }  from '../../../context/AuthContext';
import StatusBadge  from '../../shared/StatusBadge';
import { BOM_UOM_OPTIONS } from '../../../config/fields.config';

/**
 * Builds a nested tree from a flat depth-sorted array.
 * Each node: { ...entry, children: [] }
 */
export function buildTree(flat) {
  if (!flat || !flat.length) return [];
  const roots = [];
  const stack  = []; // stack of { node, depth }

  for (const e of flat) {
    const node = { ...e, children: [] };
    const depth = e.depth ?? 0;

    // Pop stack back to parent level
    while (stack.length && stack[stack.length - 1].depth >= depth) stack.pop();

    if (stack.length === 0) {
      roots.push(node);
    } else {
      stack[stack.length - 1].node.children.push(node);
    }
    stack.push({ node, depth });
  }
  return roots;
}

/**
 * BomNode — single row in the tree, handles expand/collapse,
 * inline editing, keyboard navigation.
 */
function BomNode({
  node, level, focusId, setFocusId,
  onRemove, onInlineEdit, canEdit,
  optionGroups = [],
}) {
  const [expanded, setExpanded] = useState(level < 2);
  const hasChildren = node.children && node.children.length > 0;
  const isFocused   = focusId === node.id;
  const rowRef      = useRef();

  // Keyboard navigation
  const handleKeyDown = useCallback((e) => {
    if (e.key === 'ArrowRight' && hasChildren) { setExpanded(true);  e.preventDefault(); }
    if (e.key === 'ArrowLeft'  && hasChildren) { setExpanded(false); e.preventDefault(); }
    if (e.key === 'ArrowDown') {
      const next = rowRef.current?.parentElement?.nextSibling?.querySelector('[data-bom-row]');
      if (next) { next.focus(); e.preventDefault(); }
    }
    if (e.key === 'ArrowUp') {
      const prev = rowRef.current?.parentElement?.previousSibling?.querySelector('[data-bom-row]');
      if (prev) { prev.focus(); e.preventDefault(); }
    }
  }, [hasChildren]);

  const optGroup = optionGroups.find(g => g.id === node.optionGroupId);
  const indent   = level * 20;

  return (
    <div style={{ borderLeft: optGroup ? '3px solid #f59e0b' : undefined }}>
      {/* Optional group header */}
      {optGroup && level > 0 && node === node /* first in group heuristic handled in parent */ && (
        <div style={{ paddingLeft: indent + 8, fontSize: 11, color: '#d97706', fontWeight: 700, paddingTop: 2 }}>
          ▸ {optGroup.groupName}{optGroup.isRequired ? ' (Required)' : ''}
        </div>
      )}

      {/* Row */}
      <div
        ref={rowRef}
        data-bom-row="1"
        tabIndex={0}
        onFocus={() => setFocusId?.(node.id)}
        onKeyDown={handleKeyDown}
        style={{
          display: 'flex',
          alignItems: 'center',
          padding: '6px 10px',
          paddingLeft: indent + 10,
          borderBottom: '1px solid var(--border)',
          background: isFocused ? 'rgba(37,99,235,.06)' : undefined,
          cursor: 'default',
          outline: isFocused ? '2px solid var(--primary)' : 'none',
          outlineOffset: -1,
          gap: 6,
          minWidth: 0,
        }}
      >
        {/* Expand chevron */}
        <button
          onClick={() => setExpanded(e => !e)}
          style={{
            background: 'none', border: 'none', cursor: hasChildren ? 'pointer' : 'default',
            visibility: hasChildren ? 'visible' : 'hidden',
            color: 'var(--text-muted)', fontSize: 10, padding: '0 2px', lineHeight: 1, flexShrink: 0,
          }}
          tabIndex={-1}
        >
          {expanded ? '▼' : '▶'}
        </button>

        {/* Find No */}
        <span style={{ fontFamily: 'var(--font-mono)', fontSize: 11, color: 'var(--text-muted)', width: 40, flexShrink: 0 }}>
          {node.findNo || '—'}
        </span>

        {/* Part ID */}
        <span style={{ fontFamily: 'var(--font-mono)', fontSize: 12, color: 'var(--primary)', fontWeight: 600, width: 90, flexShrink: 0 }}>
          {node.partId}
        </span>

        {/* Name */}
        <span style={{ fontSize: 12, flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {node.name}
        </span>

        {/* Qty — inline editable */}
        <InlineCell value={String(node.qty)} onSave={v => onInlineEdit?.(node, 'qty', v)} canEdit={canEdit} style={{ width: 50, textAlign: 'right', fontFamily: 'var(--font-mono)', fontSize: 12, fontWeight: 600 }} />

        {/* UOM */}
        <InlineCell value={node.uom} onSave={v => onInlineEdit?.(node, 'uom', v)} canEdit={canEdit}
          type="select" options={BOM_UOM_OPTIONS}
          style={{ width: 50, fontSize: 11, color: 'var(--text-muted)' }} />

        {/* Ref Designator */}
        <InlineCell value={node.refDesignator || ''} onSave={v => onInlineEdit?.(node, 'refDesignator', v)} canEdit={canEdit}
          style={{ width: 70, fontFamily: 'var(--font-mono)', fontSize: 11 }} placeholder="Ref Des" />

        {/* Notes */}
        <InlineCell value={node.notes || ''} onSave={v => onInlineEdit?.(node, 'notes', v)} canEdit={canEdit}
          style={{ width: 100, fontSize: 11, color: 'var(--text-muted)' }} placeholder="Notes" />

        {/* Status */}
        {node.partStatus && (
          <span style={{ flexShrink: 0 }}>
            <StatusBadge status={node.partStatus} />
          </span>
        )}

        {/* Remove */}
        {canEdit && (
          <button
            onClick={() => onRemove?.(node)}
            tabIndex={-1}
            style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', fontSize: 14, padding: '0 2px', flexShrink: 0 }}
            title="Remove from BOM"
          >✕</button>
        )}
      </div>

      {/* Children */}
      {expanded && hasChildren && (
        <div>
          {node.children.map(child => (
            <BomNode
              key={child.id}
              node={child}
              level={level + 1}
              focusId={focusId}
              setFocusId={setFocusId}
              onRemove={onRemove}
              onInlineEdit={onInlineEdit}
              canEdit={canEdit}
              optionGroups={optionGroups}
            />
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * InlineCell — click to edit, blur/Enter to save.
 */
function InlineCell({ value, onSave, canEdit, style = {}, type, options, placeholder }) {
  const [editing, setEditing] = useState(false);
  const [val, setVal]         = useState(value);

  // Sync external value changes
  useEffect(() => setVal(value), [value]);

  const commit = () => {
    setEditing(false);
    if (val !== value) onSave?.(val);
  };

  if (!canEdit) {
    return <span style={{ padding: '2px 4px', ...style }}>{value || <span style={{ color: 'var(--text-muted)' }}>—</span>}</span>;
  }

  if (editing) {
    if (type === 'select') {
      return (
        <select
          autoFocus value={val}
          onChange={e => { setVal(e.target.value); setEditing(false); onSave?.(e.target.value); }}
          onBlur={() => setEditing(false)}
          style={{ ...style, border: '1px solid var(--primary)', borderRadius: 4, padding: '1px 3px', background: 'var(--bg-primary)', color: 'var(--text-primary)', fontFamily: 'inherit' }}
        >
          {options.map(o => <option key={o}>{o}</option>)}
        </select>
      );
    }
    return (
      <input
        autoFocus value={val}
        onChange={e => setVal(e.target.value)}
        onBlur={commit}
        onKeyDown={e => { if (e.key === 'Enter') commit(); if (e.key === 'Escape') { setEditing(false); setVal(value); } }}
        style={{ ...style, border: '1px solid var(--primary)', borderRadius: 4, padding: '1px 4px', background: 'var(--bg-primary)', color: 'var(--text-primary)', fontFamily: 'inherit' }}
      />
    );
  }

  return (
    <span
      onClick={() => setEditing(true)}
      title="Click to edit"
      style={{ padding: '2px 4px', borderRadius: 3, cursor: 'text', ...style,
        borderBottom: '1px dashed transparent',
      }}
      onMouseEnter={e => e.currentTarget.style.borderBottomColor = 'var(--primary)'}
      onMouseLeave={e => e.currentTarget.style.borderBottomColor = 'transparent'}
    >
      {value || <span style={{ color: 'var(--text-muted)' }}>{placeholder || '—'}</span>}
    </span>
  );
}

/**
 * BomTree — the full tree panel with header, expand/collapse all,
 * flat/tree view toggle, and keyboard navigation.
 */
export default function BomTree({
  flatNodes = [],
  parentId,
  parentName,
  optionGroups = [],
  onRemove,
  onInlineEdit,
  canEdit,
  breadcrumb = [],
  onBreadcrumbClick,
}) {
  const [viewMode, setViewMode] = useState('tree');  // 'tree' | 'flat'
  const [focusId,  setFocusId]  = useState(null);
  const [allExpanded, setAllExpanded] = useState(false);

  const tree = buildTree(flatNodes);

  // Column header row
  const ColHeaders = () => (
    <div style={{
      display: 'flex', alignItems: 'center', padding: '6px 10px',
      background: 'var(--bg-secondary)', borderBottom: '1px solid var(--border)',
      fontSize: 10, fontWeight: 700, color: 'var(--text-muted)',
      textTransform: 'uppercase', letterSpacing: '.6px', gap: 6,
    }}>
      <span style={{ width: 22, flexShrink: 0 }} />
      <span style={{ width: 40, flexShrink: 0 }}>Find No</span>
      <span style={{ width: 90, flexShrink: 0 }}>Part ID</span>
      <span style={{ flex: 1 }}>Name</span>
      <span style={{ width: 50, textAlign: 'right' }}>Qty</span>
      <span style={{ width: 50 }}>UOM</span>
      <span style={{ width: 70 }}>Ref Des</span>
      <span style={{ width: 100 }}>Notes</span>
      <span style={{ width: 60 }}>Status</span>
      {canEdit && <span style={{ width: 20 }} />}
    </div>
  );

  return (
    <div style={{ border: '1px solid var(--border)', borderRadius: 8, overflow: 'hidden' }}>
      {/* Breadcrumb */}
      {breadcrumb.length > 0 && (
        <div style={{ padding: '6px 12px', background: 'var(--bg-tertiary)', borderBottom: '1px solid var(--border)', fontSize: 12, display: 'flex', gap: 4, alignItems: 'center', flexWrap: 'wrap' }}>
          {breadcrumb.map((b, i) => (
            <React.Fragment key={b.id}>
              {i > 0 && <span style={{ color: 'var(--text-muted)' }}>›</span>}
              <button onClick={() => onBreadcrumbClick?.(b)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--primary)', fontWeight: i === breadcrumb.length-1 ? 700 : 400, fontSize: 12, padding: 0, fontFamily: 'inherit' }}>
                {b.name || b.id}
              </button>
            </React.Fragment>
          ))}
        </div>
      )}

      {/* Toolbar */}
      <div style={{ padding: '8px 12px', background: 'var(--bg-secondary)', borderBottom: '1px solid var(--border)', display: 'flex', gap: 8, alignItems: 'center' }}>
        <span style={{ fontSize: 13, fontWeight: 700, flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {parentId} {parentName ? `— ${parentName}` : ''}
          <span style={{ fontSize: 11, color: 'var(--text-muted)', marginLeft: 8 }}>{flatNodes.length} line{flatNodes.length !== 1 ? 's' : ''}</span>
        </span>
        <button className="btn btn-sm btn-secondary" onClick={() => setAllExpanded(true)}>Expand All</button>
        <button className="btn btn-sm btn-secondary" onClick={() => setAllExpanded(false)}>Collapse All</button>
        <button className={`btn btn-sm ${viewMode==='tree' ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setViewMode('tree')}>Tree</button>
        <button className={`btn btn-sm ${viewMode==='flat' ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setViewMode('flat')}>Flat</button>
      </div>

      {flatNodes.length === 0 ? (
        <div className="empty-state" style={{ padding: '24px 0' }}>
          <div className="empty-state-icon">📋</div>
          <div className="empty-state-title">No BOM entries</div>
          <div className="empty-state-text">Add components to build the bill of materials</div>
        </div>
      ) : (
        <>
          <ColHeaders />
          {viewMode === 'flat' ? (
            // Flat view — sorted by depth then find_no
            <div>
              {[...flatNodes].sort((a,b) => (a.depth||0)-(b.depth||0) || (a.findNo||'').localeCompare(b.findNo||'')).map(node => (
                <div key={node.id} style={{
                  display: 'flex', alignItems: 'center', padding: '5px 10px',
                  paddingLeft: ((node.depth||0)*14) + 10,
                  borderBottom: '1px solid var(--border)', gap: 6, fontSize: 12,
                }}>
                  <span style={{ fontFamily: 'var(--font-mono)', fontSize: 11, color: 'var(--text-muted)', width: 40 }}>{node.findNo||'—'}</span>
                  <span style={{ fontFamily: 'var(--font-mono)', color: 'var(--primary)', width: 90 }}>{node.partId}</span>
                  <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{node.name}</span>
                  <span style={{ fontFamily: 'var(--font-mono)', width: 50, textAlign: 'right' }}>{node.qty}</span>
                  <span style={{ width: 50, color: 'var(--text-muted)' }}>{node.uom}</span>
                  <span style={{ width: 70, fontFamily: 'var(--font-mono)', fontSize: 11 }}>{node.refDesignator||'—'}</span>
                  <span style={{ width: 100, color: 'var(--text-muted)', fontSize: 11 }}>{node.notes||'—'}</span>
                  {node.partStatus && <StatusBadge status={node.partStatus} />}
                  {canEdit && <button onClick={() => onRemove?.(node)} style={{ background:'none',border:'none',cursor:'pointer',color:'var(--text-muted)',fontSize:13,padding:'0 2px' }}>✕</button>}
                </div>
              ))}
            </div>
          ) : (
            // Tree view
            <div>
              {tree.map(node => (
                <AllExpandWrapper key={node.id} allExpanded={allExpanded}>
                  <BomNode
                    node={node}
                    level={0}
                    focusId={focusId}
                    setFocusId={setFocusId}
                    onRemove={onRemove}
                    onInlineEdit={onInlineEdit}
                    canEdit={canEdit}
                    optionGroups={optionGroups}
                  />
                </AllExpandWrapper>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

// Wrapper that forces expand/collapse all via key
function AllExpandWrapper({ children, allExpanded }) {
  return <div key={String(allExpanded)}>{children}</div>;
}
