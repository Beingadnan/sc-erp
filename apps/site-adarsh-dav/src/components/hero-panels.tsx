'use client';

import { flushSync } from 'react-dom';
import { useState } from 'react';
import { Pic } from '@/components/pic';
import type { Photo } from '@/content';

export interface Panel {
  label: string;
  note: string;
  photo: Photo;
}

/**
 * The school's own photographs as tall panels: one stands open, the others show their name
 * sideways. Pointing at or focusing a panel opens it. The change is animated with a view
 * transition (snapshots moved by the browser), so no width is animated; without support, or
 * with reduced motion, it simply switches. On phones the panels become a swipeable row.
 */
export function HeroPanels({ panels }: { panels: Panel[] }) {
  const [active, setActive] = useState(0);

  const open = (i: number) => {
    if (i === active) return;
    const doc = document as Document & {
      startViewTransition?: (cb: () => void) => unknown;
    };
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const narrow = window.matchMedia('(max-width: 48rem)').matches;
    if (doc.startViewTransition && !still && !narrow) {
      doc.startViewTransition(() => flushSync(() => setActive(i)));
    } else {
      setActive(i);
    }
  };

  return (
    <ul className="panels" aria-label="Around the school">
      {panels.map((p, i) => (
        <li
          key={p.label}
          className="panel"
          data-open={i === active || undefined}
          style={{ viewTransitionName: `panel-${i}` }}
          onPointerEnter={(e) => {
            if (e.pointerType === 'mouse') open(i);
          }}
        >
          <button
            type="button"
            className="panel-btn"
            aria-pressed={i === active}
            onClick={() => open(i)}
            onFocus={() => open(i)}
          >
            <span className="visually-hidden">Show {p.label}</span>
          </button>
          <Pic photo={p.photo} sizes="(max-width: 48rem) 85vw, 40vw" eager={i === 0} />
          <span className="panel-side" aria-hidden>
            {p.label}
          </span>
          <span className="panel-cap">
            <b>{p.label}</b>
            <span>{p.note}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}
