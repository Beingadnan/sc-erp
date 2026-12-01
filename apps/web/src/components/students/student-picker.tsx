'use client';

import { useEffect, useState } from 'react';
import type { StudentListItem } from '@/lib/api';
import { fullName } from '@/lib/format';
import { useApi } from '@/lib/use-api';
import { Field } from '@/components/ui';

/** Find one student by name, admission number or parent's phone. */
export function StudentPicker({
  value,
  onChange,
  label = 'Student',
  includeLeft = false,
}: {
  value: StudentListItem | null;
  onChange: (s: StudentListItem | null) => void;
  label?: string;
  /** Also find students who have left (for character certificates and the like). */
  includeLeft?: boolean;
}) {
  const [q, setQ] = useState('');
  const [debounced, setDebounced] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setDebounced(q.trim()), 300);
    return () => clearTimeout(t);
  }, [q]);
  const found = useApi<{ data: StudentListItem[] }>(
    debounced.length >= 2 && !value
      ? `/students?limit=8${includeLeft ? '' : '&status=active'}&q=${encodeURIComponent(debounced)}`
      : null,
  );
  if (value)
    return (
      <div className="flex flex-col gap-1">
        <span className="text-sm font-semibold text-slate-800">{label}</span>
        <div className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2 text-sm">
          <span>
            <span className="font-medium">{fullName(value)}</span>
            <span className="text-slate-500">
              {' '}
              · {value.className ? `${value.className} – ${value.sectionName}` : 'Left'} ·{' '}
              {value.admissionNumber}
            </span>
          </span>
          <button
            type="button"
            className="text-xs text-brand-700 underline"
            onClick={() => {
              onChange(null);
              setQ('');
            }}
          >
            Change
          </button>
        </div>
      </div>
    );
  return (
    <div className="flex flex-col gap-1">
      <Field
        label={label}
        placeholder="Name, admission no. or phone"
        value={q}
        onChange={(e) => setQ(e.target.value)}
      />
      {found.data && (
        <ul className="max-h-56 overflow-auto rounded-lg border border-slate-200 text-sm">
          {found.data.data.length === 0 && (
            <li className="px-3 py-2 text-slate-500">No matching students</li>
          )}
          {found.data.data.map((s) => (
            <li key={s.id}>
              <button
                type="button"
                className="w-full px-3 py-2 text-left hover:bg-slate-50"
                onClick={() => onChange(s)}
              >
                {fullName(s)}{' '}
                <span className="text-slate-500">
                  · {s.className ? `${s.className} – ${s.sectionName}` : 'Left'} ·{' '}
                  {s.admissionNumber}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
