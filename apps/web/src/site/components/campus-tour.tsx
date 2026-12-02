'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Pic } from '@/site/components/pic';
import type { Photo } from '@/site/content';

export interface Place {
  id: string;
  name: string;
  /** A real figure for this place, when the school has one. */
  figure?: { value: string; unit?: string; label: string };
  text: string;
  photo: Photo;
}

/**
 * Full-screen campus tour (after MotionSites "Villa Tour"): the chosen place fills the screen,
 * a glass card lists every place with its figure, and the page title sits large over the photo.
 * Photos cross-fade (opacity only). Without JavaScript the first place and the full list show.
 */
export function CampusTour({ places, facts }: { places: Place[]; facts: Array<[string, string]> }) {
  const [i, setI] = useState(0);
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  const place = places[i]!;
  const go = (n: number) => setI((n + places.length) % places.length);

  return (
    <section
      className={ready ? 'tour js' : 'tour'}
      aria-labelledby="tour-h"
      onKeyDown={(e) => {
        if (e.key === 'ArrowRight') go(i + 1);
        if (e.key === 'ArrowLeft') go(i - 1);
      }}
    >
      <div className="tour-stage">
        {places.map((p, n) => (
          <Pic
            key={p.id}
            photo={p.photo}
            sizes="100vw"
            eager={n === 0}
            className="tour-img"
            off={n !== i}
          />
        ))}
      </div>

      <div className="container tour-grid">
        <div className="tour-title">
          <p className="tour-where">{place.name}</p>
          <h1 id="tour-h" className="tour-h">
            Walk the campus.
          </h1>
        </div>

        <div className="tour-card">
          <p className="tour-card-k">Choose a place</p>
          <div className="tour-now" aria-live="polite">
            {place.figure ? (
              <p className="tour-fig num">
                {place.figure.value}
                {place.figure.unit && <small>{place.figure.unit}</small>}
                <span>{place.figure.label}</span>
              </p>
            ) : (
              <p className="tour-fig tour-fig-word">{place.name}</p>
            )}
            <p className="tour-text">{place.text}</p>
          </div>

          <ul className="tour-places">
            {places.map((p, n) => (
              <li key={p.id}>
                <button type="button" aria-pressed={n === i} onClick={() => setI(n)}>
                  {p.name}
                </button>
              </li>
            ))}
          </ul>

          <dl className="tour-facts">
            {facts.map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>

          <div className="tour-actions">
            <button
              type="button"
              className="tour-arrow"
              onClick={() => go(i - 1)}
              aria-label="Previous place"
            >
              <svg viewBox="0 0 24 24" aria-hidden>
                <path d="M15 5l-7 7 7 7" />
              </svg>
            </button>
            <span className="tour-count num">
              {i + 1} of {places.length}
            </span>
            <button
              type="button"
              className="tour-arrow"
              onClick={() => go(i + 1)}
              aria-label="Next place"
            >
              <svg viewBox="0 0 24 24" aria-hidden>
                <path d="M9 5l7 7-7 7" />
              </svg>
            </button>
            <Link className="btn btn-glass" href="/contact">
              Plan a visit
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}
