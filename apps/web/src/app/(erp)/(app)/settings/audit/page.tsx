'use client';

import { useCallback, useEffect, useState } from 'react';
import { ApiError, api } from '@/lib/api';
import type { AuditEntry } from '@/lib/api';
import {
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  PageHeader,
  Skeleton,
  Table,
  Td,
} from '@/components/ui';

const ENTITIES = ['', 'tenant', 'campus', 'membership', 'role'];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const words = (key: string) =>
  key
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_.]+/g, ' ')
    .toLowerCase()
    .trim();
const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** "attendance.settings_updated" → "Attendance settings updated". */
const actionLabel = (action: string) => sentence(words(action));

const show = (v: unknown): string | null => {
  if (v === null || v === undefined || v === '') return '—';
  if (typeof v === 'string') return UUID.test(v) ? null : v.length > 60 ? `${v.slice(0, 57)}…` : v;
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  if (Array.isArray(v)) return `${v.length} item${v.length === 1 ? '' : 's'}`;
  return null;
};

/** Readable lines for a change: "rank rule: everyone → passed_only", "title: Holiday". */
function diffLines(diff: unknown): string[] {
  if (!diff || typeof diff !== 'object') return [];
  const lines: string[] = [];
  for (const [key, value] of Object.entries(diff as Record<string, unknown>)) {
    if (key.endsWith('Id') || key.endsWith('Ids') || key === 'id') continue;
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      const o = value as Record<string, unknown>;
      if ('from' in o || 'to' in o) {
        lines.push(`${words(key)}: ${show(o.from) ?? '…'} → ${show(o.to) ?? '…'}`);
      } else {
        const inner = Object.entries(o)
          .map(([k, v]) => (show(v) === null ? null : `${words(k)} ${show(v)}`))
          .filter(Boolean);
        if (inner.length) lines.push(`${words(key)}: ${inner.join(', ')}`);
      }
      continue;
    }
    const text = show(value);
    if (text !== null) lines.push(`${words(key)}: ${text}`);
  }
  return lines;
}

export default function AuditPage() {
  const [entity, setEntity] = useState('');
  const [rows, setRows] = useState<AuditEntry[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    async (next: string | null, replace: boolean) => {
      setLoading(true);
      try {
        const q = new URLSearchParams({ limit: '25' });
        if (entity) q.set('entity', entity);
        if (next) q.set('cursor', next);
        const page = await api<{ data: AuditEntry[]; nextCursor: string | null }>(
          `/audit-logs?${q}`,
        );
        setRows((r) => (replace ? page.data : [...r, ...page.data]));
        setCursor(page.nextCursor);
        setError(null);
      } catch (e) {
        setError(e instanceof ApiError ? e.message : 'Could not load the audit log');
      } finally {
        setLoading(false);
      }
    },
    [entity],
  );

  useEffect(() => {
    void load(null, true);
  }, [load]);

  return (
    <>
      <PageHeader
        title="Audit log"
        description="Every change to settings, roles and staff access. Entries cannot be edited or deleted."
        actions={
          <select
            aria-label="Filter by type"
            className="ui-control w-48"
            value={entity}
            onChange={(e) => setEntity(e.target.value)}
          >
            {ENTITIES.map((e) => (
              <option key={e} value={e}>
                {e ? e[0]!.toUpperCase() + e.slice(1) : 'All changes'}
              </option>
            ))}
          </select>
        }
      />
      <Card>
        {error && <Alert>{error}</Alert>}
        {loading && !rows.length ? (
          <Skeleton rows={6} />
        ) : !rows.length ? (
          !error && <EmptyState title="Nothing recorded yet" />
        ) : (
          <>
            <Table head={['When', 'Who', 'What', 'Details']}>
              {rows.map((r) => (
                <tr key={r.id}>
                  <Td className="whitespace-nowrap text-slate-600">
                    {new Date(r.createdAt).toLocaleString('en-IN', {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                    })}
                  </Td>
                  <Td>
                    {r.actorName ?? 'System'}{' '}
                    {r.actorType === 'platform' && <Badge tone="amber">Platform</Badge>}
                  </Td>
                  <Td>
                    <span className="font-medium">{actionLabel(r.action)}</span>
                  </Td>
                  <Td>
                    {r.diff && (
                      <div className="max-w-md text-xs text-slate-600">
                        {diffLines(r.diff)
                          .slice(0, 4)
                          .map((line, i) => (
                            <p key={i} className="truncate">
                              {line}
                            </p>
                          ))}
                        <details className="mt-1">
                          <summary className="cursor-pointer text-brand-700">All details</summary>
                          <pre className="mt-1 overflow-x-auto whitespace-pre-wrap">
                            {JSON.stringify(r.diff, null, 1)}
                          </pre>
                        </details>
                      </div>
                    )}
                  </Td>
                </tr>
              ))}
            </Table>
            {cursor && (
              <div className="mt-4 flex justify-center">
                <Button
                  variant="secondary"
                  loading={loading}
                  onClick={() => void load(cursor, false)}
                >
                  Load more
                </Button>
              </div>
            )}
          </>
        )}
      </Card>
    </>
  );
}
