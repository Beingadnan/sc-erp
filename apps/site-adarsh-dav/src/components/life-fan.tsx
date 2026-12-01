import { PHOTOS, type Photo } from '@/content';

/** Left to right: rotation (deg) and drop (px) on the arc. */
const CARDS: Array<{ photo: Photo; caption: string; r: number; y: number }> = [
  { photo: PHOTOS.campusEntrance, caption: 'The school gate', r: -18, y: 92 },
  { photo: PHOTOS.campusSeated, caption: 'Assembly on the ground', r: -9, y: 22 },
  { photo: PHOTOS.campusAssembly, caption: 'Morning prayer', r: 0, y: 0 },
  { photo: PHOTOS.campusCourtyard, caption: 'Building and playground', r: 9, y: 22 },
  { photo: PHOTOS.campusMorning, caption: 'Lined up for the day', r: 18, y: 92 },
];

/**
 * "Life at our school" (after MotionSites "Coastal Cards"): a centred title over the school's
 * photos fanned in an arc. Where the browser supports scroll-driven animation the fan opens
 * from a stack as it scrolls into view; elsewhere, and with reduced motion, it is simply open.
 * Pure CSS, no script.
 */
export function LifeFan() {
  return (
    <section className="cc" aria-labelledby="cc-h">
      <div className="container cc-head">
        <h2 id="cc-h" className="cc-h">
          Life at Adarsh D.A.V.
        </h2>
        <p className="cc-p">Mornings on our ground, in front of the building we learn in.</p>
      </div>
      <ul className="cc-fan">
        {CARDS.map((c) => (
          <li
            key={c.photo.src}
            className="cc-card"
            style={{ ['--r' as string]: `${c.r}deg`, ['--y' as string]: `${c.y}px` }}
          >
            <figure>
              <img
                src={`${c.photo.src}-900.webp`}
                srcSet={`${c.photo.src}-900.webp 900w, ${c.photo.src}-${Math.max(...c.photo.widths)}.webp ${Math.max(...c.photo.widths)}w`}
                sizes="(max-width: 48rem) 70vw, 22vw"
                width={c.photo.w}
                height={c.photo.h}
                alt={c.photo.alt}
                loading="lazy"
                decoding="async"
              />
              <figcaption>{c.caption}</figcaption>
            </figure>
          </li>
        ))}
      </ul>
    </section>
  );
}
