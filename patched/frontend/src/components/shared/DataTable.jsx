/**
 * FILE: DataTable.jsx
 * PATH: src/components/shared/DataTable.jsx
 *
 * PURPOSE:
 *   Reusable table component used by every module list (Parts, Users, Roles, etc.).
 *   Write once, configure per module — no table code duplicated anywhere.
 *
 * PROPS:
 *   columns      Array of { key, label, render?(row)=>ReactNode, width?, align?, mono? }
 *   data         Array of row objects
 *   loading      bool — shows spinner while loading
 *   onRowClick   (row) => void — called when a row is clicked
 *   perPage      number — rows per page (default: APP_CONFIG.defaultPageSize)
 *   emptyIcon    string — icon shown when data is empty
 *   emptyTitle   string — heading shown when data is empty
 *   emptySubtitle string — sub-text shown when data is empty
 *   rowActions   (row) => ReactNode — buttons rendered in the last "Actions" column
 *
 * USAGE:
 *   <DataTable
 *     columns={[{ key:'id', label:'Part No.', mono:true }, { key:'name', label:'Name' }]}
 *     data={parts}
 *     loading={loading}
 *     onRowClick={row => setViewPart(row)}
 *     rowActions={row => <button onClick={() => handleDelete(row)}>✕</button>}
 *   />
 */

import React, { useState } from 'react';
import EmptyState  from './EmptyState';
import Pagination  from './Pagination';
import APP_CONFIG  from '../../config/app.config';

/**
 * DataTable — reusable table used by every module list.
 *
 * columns: Array of { key, label, render?(row) => ReactNode, width?, align?, mono? }
 * data:    Array of row objects
 * loading: bool
 * onRowClick?(row) => void
 * perPage: number (defaults to APP_CONFIG.defaultPageSize)
 * emptyIcon / emptyTitle / emptySubtitle: empty state customisation
 * actionColumn: ReactNode rendered as the last <th> (e.g. "Actions")
 * rowActions?(row) => ReactNode rendered in the last <td>
 */
export default function DataTable({
  columns = [],
  data    = [],
  loading = false,
  onRowClick,
  perPage  = APP_CONFIG.defaultPageSize,
  emptyIcon    = '⊘',
  emptyTitle   = 'No records found',
  emptySubtitle,
  rowActions,
}) {
  const [page, setPage] = useState(1);

  const totalPages = Math.ceil(data.length / perPage);
  const pageData   = data.slice((page - 1) * perPage, page * perPage);

  if (loading) {
    return (
      <div className="page-loading">
        <div className="spinner" />
      </div>
    );
  }

  if (data.length === 0) {
    return <EmptyState icon={emptyIcon} title={emptyTitle} subtitle={emptySubtitle} />;
  }

  return (
    <div className="card">
      <div className="table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              {columns.map(col => (
                <th
                  key={col.key}
                  style={{
                    width:     col.width     || undefined,
                    textAlign: col.align     || 'left',
                  }}
                >
                  {col.label}
                </th>
              ))}
              {rowActions && <th style={{ width: 100 }}>Actions</th>}
            </tr>
          </thead>
          <tbody>
            {pageData.map((row, ri) => (
              <tr
                key={row.id || ri}
                onClick={onRowClick ? () => onRowClick(row) : undefined}
                style={onRowClick ? { cursor: 'pointer' } : undefined}
              >
                {columns.map(col => (
                  <td
                    key={col.key}
                    style={{ textAlign: col.align || 'left' }}
                    className={col.mono ? 'id-cell' : col.className || ''}
                  >
                    {col.render ? col.render(row) : (row[col.key] ?? '—')}
                  </td>
                ))}
                {rowActions && (
                  <td onClick={e => e.stopPropagation()}>
                    <div style={{ display: 'flex', gap: 3 }}>
                      {rowActions(row)}
                    </div>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Pagination
        page={page}
        total={data.length}
        perPage={perPage}
        onChange={p => setPage(p)}
      />
    </div>
  );
}
