import Link from 'next/link';
import { HomeHero } from '@/site/components/home-hero';
import { LifeFan } from '@/site/components/life-fan';
import { Pic } from '@/site/components/pic';
import { ADMISSION_STEPS, FACILITIES, PEOPLE, PHOTOS, SCHOOL, STAGES } from '@/site/content';

const tel = (p: string) => `tel:${p.replace(/\s/g, '')}`;

export default function Home() {
  return (
    <>
      <HomeHero />

      <LifeFan />

      {/* ---------------------------------------------------------------- principal */}
      <section className="band spot-band" aria-labelledby="pr-h">
        <div className="container">
          <figure className="spot">
            <h2 id="pr-h" className="spot-h">
              From the Principal
            </h2>
            <svg className="spot-mark" viewBox="0 0 40 32" aria-hidden>
              <path d="M0 32V19C0 8 6 2 16 0l2 5c-6 2-9 6-9 11h8v16H0Zm22 0V19c0-11 6-17 16-19l2 5c-6 2-9 6-9 11h8v16H22Z" />
            </svg>
            <blockquote className="spot-quote">
              <p>{PEOPLE.principal.message[0]}</p>
            </blockquote>
            <figcaption className="spot-foot">
              <div className="spot-who">
                <img
                  src={`${PEOPLE.principal.photo.src}-${PEOPLE.principal.photo.widths[0]}.webp`}
                  alt={PEOPLE.principal.photo.alt}
                  width={72}
                  height={72}
                  loading="lazy"
                  decoding="async"
                />
                <p>
                  <b>{PEOPLE.principal.name}</b>
                  <span>Principal, {PEOPLE.principal.qual}</span>
                  <Link href="/about">Read the full message</Link>
                </p>
              </div>
              <dl className="spot-figs">
                <div>
                  <dt>Teachers</dt>
                  <dd className="num">{PEOPLE.staff.total}</dd>
                </div>
                <div>
                  <dt>Classrooms</dt>
                  <dd className="num">25</dd>
                </div>
                <div>
                  <dt>Campus</dt>
                  <dd className="num">
                    12,342<small> m²</small>
                  </dd>
                </div>
              </dl>
            </figcaption>
          </figure>
        </div>
      </section>

      {/* ---------------------------------------------------------------- classes */}
      <section className="band container ladder-sec" aria-labelledby="cl-h">
        <div className="sec-top">
          <h2 id="cl-h" className="sec-h">
            Four stages, one school.
          </h2>
          <Link className="more" href="/academics">
            Academics, rules and uniform
          </Link>
        </div>
        <ol className="ladder">
          {STAGES.map((s) => (
            <li key={s.name}>
              <p className="ladder-classes">{s.classes}</p>
              <h3>{s.name}</h3>
              <p>{s.text}</p>
            </li>
          ))}
        </ol>
        <div className="ladder-cta">
          <Link className="btn btn-accent" href="/admissions#enquire">
            Enquire about a class
          </Link>
          <p>Admissions are open from LKG to Class IX.</p>
        </div>
      </section>

      {/* ---------------------------------------------------------------- campus */}
      <section className="band band-soft" aria-labelledby="cp-h">
        <div className="container">
          <div className="sec-top">
            <h2 id="cp-h" className="sec-h">
              Room to learn and play.
            </h2>
            <Link className="more" href="/campus">
              See the campus
            </Link>
          </div>
          <ul className="places">
            {FACILITIES.map((f) => (
              <li key={f.name}>
                <Pic
                  photo={f.photo}
                  sizes="(max-width: 40rem) 92vw, (max-width: 64rem) 46vw, 23vw"
                />
                <h3>{f.name}</h3>
                <p>{f.text}</p>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* ---------------------------------------------------------------- admissions */}
      <section className="band band-accent" aria-labelledby="ad-h">
        <div className="container admit">
          <h2 id="ad-h" className="admit-h">
            Admissions open for LKG to Class&nbsp;IX.
          </h2>
          <ol className="admit-steps">
            {ADMISSION_STEPS.map(([t, d]) => (
              <li key={t}>
                <b>{t}</b>
                <span>{d}</span>
              </li>
            ))}
          </ol>
          <div className="admit-actions">
            <Link className="btn btn-ink btn-lg" href="/admissions#enquire">
              Send an enquiry
            </Link>
            <a className="btn btn-line btn-lg" href={tel(SCHOOL.phones[0]!)}>
              Call {SCHOOL.phones[0]}
            </a>
          </div>
        </div>
      </section>

      {/* ---------------------------------------------------------------- visit */}
      <section className="band container visit" aria-labelledby="vi-h">
        <Pic photo={PHOTOS.gate} sizes="(max-width: 48rem) 92vw, 50vw" className="visit-photo" />
        <div>
          <h2 id="vi-h" className="sec-h">
            Come and see the school.
          </h2>
          <dl className="visit-dl">
            <div>
              <dt>Address</dt>
              <dd>{SCHOOL.address}</dd>
            </div>
            <div>
              <dt>Office hours</dt>
              <dd>{SCHOOL.hours}</dd>
            </div>
            <div>
              <dt>Phone</dt>
              <dd>
                {SCHOOL.phones.map((p) => (
                  <a key={p} href={tel(p)}>
                    {p}
                  </a>
                ))}
              </dd>
            </div>
          </dl>
          <a
            className="btn btn-quiet"
            href={SCHOOL.mapUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            Directions in Google Maps
          </a>
        </div>
      </section>
    </>
  );
}
