// AG Grid CSS + module registration are in main.jsx
import React from 'react';
import { AgGridReact } from 'ag-grid-react';

const DEFAULT_COL_DEF = {
  sortable:      true,
  resizable:     true,
  filter:        true,
  floatingFilter: true,
  editable:      false,
  minWidth:      80,
};

/**
 * PLMGrid — AG Grid Community v35 with React cell renderers.
 *
 * In v35 + ag-grid-react, cellRenderer MUST return JSX (not DOM nodes).
 * DOM element returns (document.createElement) crash with:
 * "Objects are not valid as a React child (found: [object HTMLDivElement])"
 */
export default function PLMGrid({
  columnDefs  = [],
  rowData     = [],
  onRowClicked,
  loading     = false,
  pagination  = true,
  pageSize    = 15,
  getRowId,
  context,
  ...rest
}) {
  const handleRowClick = React.useCallback((params) => {
    if (!onRowClicked) return;
    const tag = params.event?.target?.tagName;
    if (tag && ['BUTTON', 'INPUT', 'SELECT', 'A'].includes(tag)) return;
    onRowClicked(params.data);
  }, [onRowClicked]);

  return (
    <div style={{ width: '100%', display: 'flex', flexDirection: 'column', minHeight: 400 }}>
      <div className="ag-theme-quartz plm-grid" style={{ flex: 1, minHeight: 380 }}>
        <AgGridReact
          columnDefs={columnDefs}
          rowData={rowData}
          defaultColDef={DEFAULT_COL_DEF}
          rowHeight={30}
          headerHeight={38}
          floatingFiltersHeight={30}
          domLayout="autoHeight"
          rowSelection="single"
          onRowClicked={handleRowClick}
          loading={loading}
          pagination={pagination}
          paginationPageSize={pageSize}
          paginationPageSizeSelector={[10, 15, 25, 50, 100]}
          getRowId={getRowId}
          context={context}
          animateRows
          suppressCellFocus
          enableCellTextSelection
          tooltipShowDelay={500}
          {...rest}
        />
      </div>
    </div>
  );
}

// ── React cell renderer for action icon buttons ───────────────
// Renders clean icon-style buttons matching the reference screenshot.
// Receives config via cellRendererParams.actions.
// Calls params.context[action.key](data) on click.
function ActionButtonsRenderer(params) {
  const actions = params.actions || [];
  return (
    <div style={{ display: 'flex', gap: 2, alignItems: 'center' }}>
      {actions.map(action => {
        const isDisabled = !!(action.disabledKey && params.data[action.disabledKey]);
        return (
          <button
            key={action.key}
            title={action.title || action.label}
            disabled={isDisabled}
            onClick={e => {
              e.stopPropagation();
              if (!isDisabled) params.context?.[action.key]?.(params.data);
            }}
            style={{
              background:  'none',
              border:      'none',
              padding:     '3px 5px',
              cursor:      isDisabled ? 'not-allowed' : 'pointer',
              opacity:     isDisabled ? 0.3 : 0.75,
              color:       action.color || '#005686',
              fontSize:    16,
              lineHeight:  1,
              borderRadius: 3,
              transition:  'opacity 0.12s, background 0.12s',
              display:     'flex',
              alignItems:  'center',
            }}
            onMouseEnter={e => { if (!isDisabled) { e.currentTarget.style.opacity = '1'; e.currentTarget.style.background = 'rgba(0,86,134,0.08)'; } }}
            onMouseLeave={e => { e.currentTarget.style.opacity = isDisabled ? '0.3' : '0.75'; e.currentTarget.style.background = 'none'; }}
          >
            {action.label}
          </button>
        );
      })}
    </div>
  );
}

// ── Column definition helpers ─────────────────────────────────

// ID column — renders as a blue link (ENOVIA style)
export const colId = (field, headerName, extra = {}) => ({
  field, headerName,
  filter: 'agTextColumnFilter',
  filterParams: { filterOptions: ['contains', 'startsWith', 'equals'], maxNumConditions: 1 },
  cellRenderer: params => params.value
    ? `<span class="plm-link" style="color:#2196f3;font-weight:500;cursor:pointer;">${params.value}</span>`
    : '—',
  minWidth: 110,
  ...extra,
});

export const colText = (field, headerName, extra = {}) => ({
  field, headerName,
  filter: 'agTextColumnFilter',
  filterParams: { filterOptions: ['contains', 'startsWith', 'equals'], maxNumConditions: 1 },
  ...extra,
});

export const colNumber = (field, headerName, extra = {}) => ({
  field, headerName,
  filter: 'agNumberColumnFilter',
  filterParams: { filterOptions: ['equals', 'greaterThan', 'lessThan', 'inRange'], maxNumConditions: 1 },
  type: 'numericColumn',
  ...extra,
});

export const colDate = (field, headerName, extra = {}) => ({
  field, headerName,
  filter: 'agDateColumnFilter',
  filterParams: {
    filterOptions: ['equals', 'greaterThan', 'lessThan', 'inRange'],
    maxNumConditions: 1,
    comparator: (filterDate, cellValue) => {
      if (!cellValue) return -1;
      const d = new Date(cellValue);
      if (d < filterDate) return -1;
      if (d > filterDate) return  1;
      return 0;
    },
  },
  valueFormatter: p => p.value
    ? new Date(p.value).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' })
    : '—',
  ...extra,
});

// Status badge — ENOVIA-style pill (matches ds-state-badge in reference)
export const colStatus = (field, headerName, extra = {}) => ({
  field, headerName,
  filter: 'agTextColumnFilter',
  filterParams: { filterOptions: ['equals', 'contains'], maxNumConditions: 1 },
  cellRenderer: params => {
    if (!params.value) return '—';
    const key = String(params.value).toLowerCase().replace(/[\s-]/g, '_');
    const label = String(params.value)
      .replace(/_/g, ' ')
      .replace(/\b\w/g, c => c.toUpperCase());
    return `<span class="plm-state-badge plm-state-${key}">${label}</span>`;
  },
  ...extra,
});

/**
 * colActions — pinned right column with icon buttons.
 *
 * actions: Array of { label, title, key, color?, disabledKey? }
 *   key     → name of the function on params.context to call
 *   disabledKey → field on row data; if truthy, button is disabled
 *
 * Pass callbacks via <PLMGrid context={{ onView, onEdit, onDelete }} />
 */
export const colActions = (actions = [], extra = {}) => ({
  headerName: 'Actions',
  field: '__actions__',
  width: Math.max(actions.length * 34 + 12, 90),
  minWidth: 80,
  pinned: 'right',
  sortable: false,
  filter: false,
  floatingFilter: false,
  resizable: false,
  suppressMovable: true,
  cellRenderer: ActionButtonsRenderer,
  cellRendererParams: { actions },
  ...extra,
});
