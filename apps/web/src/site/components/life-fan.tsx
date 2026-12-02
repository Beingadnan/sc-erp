'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { PHOTOS, type Photo } from '@/site/content';

/** Left to right: rotation (deg) and drop (px) on the arc. */
const CARDS: Array<{ photo: Photo; caption: string; r: number; y: number }> = [
  { photo: PHOTOS.campusEntrance, caption: 'The school gate', r: -18, y: 92 },
  { photo: PHOTOS.campusSeated, caption: 'Assembly on the ground', r: -9, y: 22 },
  { photo: PHOTOS.campusAssembly, caption: 'Morning prayer', r: 0, y: 0 },
  { photo: PHOTOS.campusCourtyard, caption: 'Building and playground', r: 9, y: 22 },
  { photo: PHOTOS.campusMorning, caption: 'Lined up for the day', r: 18, y: 92 },
];

const big = (p: Photo) => `${p.src}-${Math.max(...p.widths)}.webp`;
const still = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * "Life at our school" (after MotionSites "Coastal Cards"): a centred title over the school's
 * photos fanned in an arc, which opens from a stack as it scrolls in. Clicking a photo opens it
 * in a popup (a native <dialog>: focus stays inside, Escape closes) that grows out of the card
 * it came from and shrinks back into it on close. Arrow keys move between photos.
 */
export function LifeFan() {
  const [open, setOpen] = useState<number | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const shown = useRef<HTMLImageElement>(null);
  const cards = useRef<Array<HTMLImageElement | null>>([]);
  const closing = useRef(false);

  /** Animate the popup photo from (or back to) its card: a FLIP on transform and opacity only. */
  const fly = useCallback((i: number, dir: 'in' | 'out') => {
    const to = shown.current;
    const from = cards.current[i];
    if (!to || !from || still()) return Promise.resolve();
    const a = from.getBoundingClientRect();
    const b = to.getBoundingClientRect();
    const dx = a.left + a.width / 2 - (b.left + b.width / 2);
    const dy = a.top + a.height / 2 - (b.top + b.height / 2);
    const s = Math.max(a.width / b.width, 0.05);
    const card = { transform: `translate(${dx}px, ${dy}px) scale(${s})`, borderRadius: '40px' };
    const full = { transform: 'none', borderRadius: '18px' };
    const anim = to.animate(dir === 'in' ? [card, full] : [full, card], {
      duration: dir === 'in' ? 520 : 380,
      easing: dir === 'in' ? 'cubic-bezier(0.16, 1, 0.3, 1)' : 'cubic-bezier(0.7, 0, 0.84, 0)',
      fill: 'both',
    });
    return anim.finished.then(() => anim.cancel());
  }, []);

  const show = (i: number) => {
    setOpen(i);
  };

  // Open the dialog once the chosen photo is in the DOM, then fly it in.
  useEffect(() => {
    const d = dialog.current;
    if (open === null || !d) return;
    if (!d.open) {
      d.showModal();
      d.querySelector<HTMLButtonElement>('.cc-close')?.focus();
      closing.current = false;
      const img = shown.current;
      const go = () => void fly(open, 'in');
      if (img && !img.complete) img.addEventListener('load', go, { once: true });
      else go();
    }
  }, [open, fly]);

  const close = useCallback(() => {
    const d = dialog.current;
    if (!d || open === null || closing.current) return;
    closing.current = true;
    d.classList.add('is-closing');
    void fly(open, 'out').then(() => {
      d.close();
      d.classList.remove('is-closing');
      setOpen(null);
      cards.current[open]?.closest('button')?.focus();
    });
  }, [open, fly]);

  const step = (by: number) => {
    if (open === null) return;
    setOpen((open + by + CARDS.length) % CARDS.length);
  };

  const now = open === null ? null : CARDS[open]!;

  return (
    <section className="cc" aria-labelledby="cc-h">
      <div className="container cc-head">
        <h2 id="cc-h" className="cc-h">
          Life at Adarsh D.A.V.
        </h2>
        <p className="cc-p">Mornings on our ground, in front of the building we learn in.</p>
      </div>

      <ul className="cc-fan">
        {CARDS.map((c, i) => (
          <li
            key={c.photo.src}
            className="cc-card"
            style={{ ['--r' as string]: `${c.r}deg`, ['--y' as string]: `${c.y}px` }}
          >
            <button
              type="button"
              className="cc-open"
              aria-haspopup="dialog"
              aria-label={`Open photo: ${c.caption}`}
              onClick={() => show(i)}
            >
              <figure>
                <img
                  ref={(el) => {
                    cards.current[i] = el;
                  }}
                  src={`${c.photo.src}-900.webp`}
                  srcSet={`${c.photo.src}-900.webp 900w, ${big(c.photo)} ${Math.max(...c.photo.widths)}w`}
                  sizes="(max-width: 48rem) 70vw, 22vw"
                  width={c.photo.w}
                  height={c.photo.h}
                  alt={c.photo.alt}
                  loading="lazy"
                  decoding="async"
                />
                <figcaption>{c.caption}</figcaption>
              </figure>
            </button>
          </li>
        ))}
      </ul>

      <dialog
        ref={dialog}
        className="cc-box"
        aria-label={now ? now.caption : 'Photo'}
        onCancel={(e) => {
          e.preventDefault();
          close();
        }}
        onClick={(e) => {
          // A click on the dimmed backdrop (the dialog itself, not its content) closes it.
          if (e.target === e.currentTarget) close();
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowRight') step(1);
          if (e.key === 'ArrowLeft') step(-1);
        }}
      >
        {now && (
          <div className="cc-box-inner">
            <img
              ref={shown}
              key={now.photo.src}
              className="cc-box-img"
              src={big(now.photo)}
              width={now.photo.w}
              height={now.photo.h}
              alt={now.photo.alt}
            />
            <div className="cc-box-bar">
              <p className="cc-box-cap" aria-live="polite">
                {now.caption}
                <span className="num">
                  {open! + 1} of {CARDS.length}
                </span>
              </p>
              <div className="cc-box-nav">
                <button
                  type="button"
                  className="cc-round"
                  onClick={() => step(-1)}
                  aria-label="Previous photo"
                >
                  <svg viewBox="0 0 24 24" aria-hidden>
                    <path d="M15 5l-7 7 7 7" />
                  </svg>
                </button>
                <button
                  type="button"
                  className="cc-round"
                  onClick={() => step(1)}
                  aria-label="Next photo"
                >
                  <svg viewBox="0 0 24 24" aria-hidden>
                    <path d="M9 5l7 7-7 7" />
                  </svg>
                </button>
              </div>
            </div>
            <button
              type="button"
              className="cc-round cc-close"
              onClick={close}
              aria-label="Close photo"
            >
              <svg viewBox="0 0 24 24" aria-hidden>
                <path d="M6 6l12 12M18 6 6 18" />
              </svg>
            </button>
          </div>
        )}
      </dialog>
    </section>
  );
}
