'use client';

import { useEffect, useState } from 'react';
import { Pic } from '@/site/components/pic';
import type { Photo } from '@/site/content';

export interface Person {
  id: string;
  name: string;
  role: string;
  /** Degrees, years of teaching. */
  detail: string;
  words: string[];
  photo: Photo | null;
  phone?: string;
}

const initials = (name: string) =>
  name
    .replace(/^(Mr|Mrs|Ms|Dr)\.?\s+/, '')
    .split(' ')
    .map((w) => w[0])
    .slice(0, 2)
    .join('');

/**
 * About page opening (after MotionSites "Talent Collective"): one person at a time, framed large,
 * with their words beside them and a row of faces to switch. Without JavaScript the Principal
 * stays on show.
 */
export function PeopleStage({ people }: { people: Person[] }) {
  const [i, setI] = useState(0);
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  const p = people[i]!;

  return (
    <section className={ready ? 'stage js' : 'stage'} aria-labelledby="stage-h">
      <div className="container stage-grid">
        <h1 id="stage-h" className="stage-h">
          The people behind our school.
        </h1>

        <div className="stage-frame">
          {people.map((q, n) =>
            q.photo ? (
              <Pic
                key={q.id}
                photo={q.photo}
                sizes="(max-width: 48rem) 70vw, 360px"
                eager={n === 0}
                className="stage-img"
                off={n !== i}
              />
            ) : (
              <span
                key={q.id}
                className="stage-img stage-initials"
                data-off={n !== i || undefined}
                aria-hidden
              >
                {initials(q.name)}
              </span>
            ),
          )}
        </div>

        <div className="stage-words" aria-live="polite">
          {p.words.map((w) => (
            <p key={w}>{w}</p>
          ))}
        </div>

        <ul className="stage-faces" aria-label="Choose a person">
          {people.map((q, n) => (
            <li key={q.id}>
              <button
                type="button"
                aria-pressed={n === i}
                aria-label={`${q.name}, ${q.role}`}
                onClick={() => setI(n)}
              >
                {q.photo ? (
                  <img
                    src={`${q.photo.src}-${q.photo.widths[0]}.webp`}
                    alt=""
                    width={56}
                    height={56}
                    decoding="async"
                  />
                ) : (
                  <span aria-hidden>{initials(q.name)}</span>
                )}
              </button>
            </li>
          ))}
        </ul>

        <dl className="stage-bar">
          <div>
            <dt className="visually-hidden">Name</dt>
            <dd className="stage-name">{p.name}</dd>
          </div>
          <div>
            <dt className="visually-hidden">Role</dt>
            <dd>{p.role}</dd>
          </div>
          <div>
            <dt className="visually-hidden">Qualifications</dt>
            <dd>{p.detail || 'Adarsh D.A.V. Public School'}</dd>
          </div>
          <div>
            <dt className="visually-hidden">Phone</dt>
            <dd>
              {p.phone ? (
                <a href={`tel:${p.phone.replace(/\s/g, '')}`}>Call {p.phone}</a>
              ) : (
                <span className="stage-none">Through the school office</span>
              )}
            </dd>
          </div>
        </dl>
      </div>
    </section>
  );
}
