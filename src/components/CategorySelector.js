'use client';

import { useMemo } from 'react';

function indexCategories(rows) {
  const byId = new Map();
  const children = new Map();
  for (const row of rows) {
    if (row.is_active === false || !row.id || !row.name?.trim()) continue;
    byId.set(row.id, row);
    if (!children.has(row.parent_id)) children.set(row.parent_id, []);
    children.get(row.parent_id).push(row);
  }
  for (const group of children.values()) {
    group.sort((a, b) => a.name.localeCompare(b.name));
  }
  return { byId, children };
}

export default function CategorySelector({ rows, value, onSelect, className }) {
  const { byId, children } = useMemo(() => indexCategories(rows), [rows]);
  const path = [];
  const seen = new Set();
  let id = value || null;
  while (id !== null && byId.has(id) && !seen.has(id)) {
    seen.add(id);
    const item = byId.get(id);
    path.unshift(item);
    id = item.parent_id;
  }
  const invalid = id !== null;
  if (invalid) path.length = 0;

  return (
    <div className="space-y-3">
      {[null, ...path].map((parent, level) => {
        const options = children.get(parent?.id ?? null) || [];
        if (level && !options.length) return null;
        const title = ['Category', 'Subcategory', 'Product type'][level] || 'Level ' + (level + 1);
        return (
          <label key={parent?.id ?? 'root'} className="block text-sm">
            <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-gray-600">{title}</span>
            <select className={className} required={level === 0}
              value={path[level]?.id ?? ''}
              onChange={event => onSelect(event.target.value || parent?.id || '')}>
              <option value="">{parent ? 'Use ' + parent.name : 'Select category'}</option>
              {options.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          </label>
        );
      })}
      {invalid && <p role="alert" className="text-xs text-red-700">Category unavailable. Select an active category.</p>}
      {path.length > 1 && <p className="text-xs text-slate-600" aria-live="polite">{path.map(item => item.name).join(' / ')}</p>}
    </div>
  );
}
