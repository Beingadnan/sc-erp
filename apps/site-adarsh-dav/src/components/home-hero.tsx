'use client';

import { useEffect, useState } from 'react';
import { ADMISSION_CLASSES, PEOPLE, PHOTOS, SCHOOL, type Photo } from '@/content';

const tel = (p: string) => `tel:${p.replace(/\s/g, '')}`;

const SLIDES: Array<{ photo: Photo; caption: string; focus: string }> = [
  {
    photo: PHOTOS.campusAssembly,
    caption: 'Morning prayer on the school ground',
    focus: '50% 40%',
  },
  {
    photo: PHOTOS.campusCourtyard,
    caption: 'The school building and playground',
    focus: '60% 45%',
  },
  { photo: PHOTOS.campusEntrance, caption: 'The school gate on Block Road', focus: '50% 35%' },
  { photo: PHOTOS.campusSeated, caption: 'Assembly, led by our teachers', focus: '45% 55%' },
];

/** Seconds each photo stays on screen. */
const HOLD = 7;

/**
 * Home hero: the school's own photos fill the screen, slowly drifting (Ken Burns) and
 * cross-fading. Each photo's progress bar is a CSS animation; when it ends the next photo
 * shows, so pausing simply pauses the animation. Reduced motion starts paused. Without
 * JavaScript the first photo, the motto and the class picker (a plain GET form) all work.
 */
export function HomeHero() {
  const [i, setI] = useState(0);
  const [paused, setPaused] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    setReady(true);
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) setPaused(true);
    const onVis = () => {
      if (document.hidden) setPaused(true);
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  const next = () => setI((n) => (n + 1) % SLIDES.length);

  return (
    <section
      className={`ch${ready ? ' js' : ''}${paused ? ' is-paused' : ''}`}
      aria-labelledby="hero-h"
      style={{ ['--hold' as string]: `${HOLD}s` }}
    >
      <div className="ch-media" aria-hidden>
        {SLIDES.map((s, n) => {
          const big = Math.max(...s.photo.widths);
          return (
            <img
              key={s.photo.src}
              className="ch-img"
              data-on={n === i || undefined}
              src={`${s.photo.src}-${big}.webp`}
              srcSet={s.photo.widths.map((w) => `${s.photo.src}-${w}.webp ${w}w`).join(', ')}
              sizes="100vw"
              width={s.photo.w}
              height={s.photo.h}
              alt=""
              style={{ objectPosition: s.focus }}
              loading={n === 0 ? 'eager' : 'lazy'}
              fetchPriority={n === 0 ? 'high' : undefined}
              decoding="async"
            />
          );
        })}
      </div>

      <div className="container ch-grid">
        <div className="ch-copy">
          <h1 id="hero-h" className="ch-h">
            <span className="ch-line">
              <span>Love,</span>
            </span>{' '}
            <span className="ch-line">
              <span>Truth</span>
            </span>{' '}
            <span className="ch-line">
              <span>&amp; Joy.</span>
            </span>
          </h1>
          <p className="ch-p">A CBSE school in Chedra, Bishnugarh, from LKG to Class&nbsp;X.</p>

          <form className="ch-pick" action="/admissions" method="get">
            <label htmlFor="pick-class" className="visually-hidden">
              Class you are looking for
            </label>
            <select id="pick-class" name="class" defaultValue="">
              <option value="" disabled>
                Choose a class
              </option>
              {ADMISSION_CLASSES.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
            <button type="submit" className="btn btn-accent">
              Enquire
            </button>
          </form>
          <a className="ch-call" href={tel(SCHOOL.phones[0]!)}>
            Or call the office on {SCHOOL.phones[0]}
          </a>
        </div>

        <div className="ch-side">
          <p className="ch-cap" aria-live="polite">
            {SLIDES[i]!.caption}
          </p>
          <div className="ch-controls">
            <ol className="ch-bars">
              {SLIDES.map((s, n) => (
                <li key={s.photo.src}>
                  <button
                    type="button"
                    aria-label={`Photo ${n + 1} of ${SLIDES.length}: ${s.caption}`}
                    aria-current={n === i || undefined}
                    onClick={() => setI(n)}
                  >
                    <span
                      className="ch-fill"
                      data-state={n < i ? 'done' : n === i ? 'run' : undefined}
                      onAnimationEnd={n === i && !paused ? next : undefined}
                    />
                  </button>
                </li>
              ))}
            </ol>
            <button
              type="button"
              className="ch-pause"
              aria-pressed={paused}
              onClick={() => setPaused((p) => !p)}
            >
              <span className="visually-hidden">
                {paused ? 'Play the photos' : 'Pause the photos'}
              </span>
              <svg viewBox="0 0 24 24" aria-hidden>
                {paused ? (
                  <path d="M8 5v14l11-7z" />
                ) : (
                  <path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" />
                )}
              </svg>
            </button>
          </div>
        </div>
      </div>

      <div className="container">
        <dl className="ch-facts">
          <div>
            <dt>CBSE affiliation</dt>
            <dd className="num">{SCHOOL.affiliationNo}</dd>
          </div>
          <div>
            <dt>Classes</dt>
            <dd>LKG to X</dd>
          </div>
          <div>
            <dt>Teachers</dt>
            <dd className="num">{PEOPLE.staff.total}</dd>
          </div>
          <div>
            <dt>Campus</dt>
            <dd className="num">
              12,342<small> m²</small>
            </dd>
          </div>
        </dl>
      </div>
    </section>
  );
}
