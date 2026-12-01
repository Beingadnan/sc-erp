'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Bell } from 'lucide-react';
import { api, post } from '@/lib/api';
import { dateTime } from '@/lib/format';

interface Inbox {
  unread: number;
  items: Array<{
    id: string;
    title: string;
    body: string;
    link: string | null;
    readAt: string | null;
    createdAt: string;
  }>;
}

/** Notification bell for staff and parents: unread count, latest items, mark as read. */
export function NotificationBell() {
  const [data, setData] = useState<Inbox | null>(null);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    try {
      setData(await api<Inbox>('/notifications'));
    } catch {
      // The bell is optional; a failed poll keeps the last state.
    }
  }, []);

  useEffect(() => {
    void load();
    const t = setInterval(() => {
      if (document.visibilityState === 'visible') void load();
    }, 60_000);
    return () => clearInterval(t);
  }, [load]);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  const read = async (id: string | 'all') => {
    await post(id === 'all' ? '/notifications/read-all' : `/notifications/${id}/read`).catch(
      () => undefined,
    );
    await load();
  };

  const unread = data?.unread ?? 0;
  return (
    <div className="relative" ref={box}>
      <button
        type="button"
        onClick={() => {
          setOpen((o) => !o);
          if (!open) void load();
        }}
        aria-expanded={open}
        aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'}
        className="relative grid size-9 place-items-center rounded-[4px] text-slate-700 hover:bg-slate-100"
      >
        <Bell aria-hidden className="size-5" strokeWidth={1.75} />
        {unread > 0 && (
          <span className="absolute top-1 right-1 grid min-w-4 place-items-center rounded-full bg-red-600 px-1 text-[10px] leading-4 font-semibold text-white">
            {unread > 99 ? '99+' : unread}
          </span>
        )}
      </button>
      {open && (
        <div className="fixed inset-x-3 top-14 z-30 rounded-lg sm:absolute sm:inset-x-auto sm:top-auto sm:right-0 sm:mt-1 sm:w-[22rem] border border-slate-200 bg-white shadow-lg">
          <div className="flex items-center justify-between border-b border-slate-100 px-3 py-2">
            <p className="text-sm font-semibold">Notifications</p>
            {unread > 0 && (
              <button
                type="button"
                className="text-xs text-brand-700 hover:underline"
                onClick={() => void read('all')}
              >
                Mark all read
              </button>
            )}
          </div>
          <ul className="max-h-96 divide-y divide-slate-100 overflow-y-auto">
            {!data?.items.length && (
              <li className="px-3 py-6 text-center text-sm text-slate-500">Nothing yet</li>
            )}
            {data?.items.map((n) => {
              const inner = (
                <>
                  <span className="flex items-start justify-between gap-2">
                    <span className={`text-sm ${n.readAt ? 'text-slate-700' : 'font-semibold'}`}>
                      {n.title}
                    </span>
                    {!n.readAt && (
                      <span
                        aria-label="Unread"
                        className="mt-1.5 size-2 shrink-0 rounded-full bg-brand-600"
                      />
                    )}
                  </span>
                  <span className="mt-0.5 line-clamp-3 block text-sm text-slate-600">{n.body}</span>
                  <span className="mt-1 block text-xs text-slate-400">{dateTime(n.createdAt)}</span>
                </>
              );
              const onClick = () => {
                if (!n.readAt) void read(n.id);
                setOpen(false);
              };
              return (
                <li key={n.id}>
                  {n.link ? (
                    <Link
                      href={n.link}
                      onClick={onClick}
                      className="block px-3 py-2.5 hover:bg-slate-50"
                    >
                      {inner}
                    </Link>
                  ) : (
                    <button
                      type="button"
                      onClick={onClick}
                      className="block w-full px-3 py-2.5 text-left hover:bg-slate-50"
                    >
                      {inner}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
