import Link from 'next/link';
import { HeroPanels } from '@/components/hero-panels';
import { Pic } from '@/components/pic';
import {
  ADMISSION_CLASSES,
  ADMISSION_STEPS,
  FACILITIES,
  PEOPLE,
  PHOTOS,
  SCHOOL,
  STAGES,
  STATS,
} from '@/content';

const tel = (p: string) => `tel:${p.replace(/\s/g, '')}`;

export default function Home() {
  return (
    <>
      <p className="notice">
        <span className="container">
          Admissions are open for LKG to Class IX. <Link href="/admissions">How to apply</Link>
        </span>
      </p>

      {/* ---------------------------------------------------------------- hero */}
      <section className="hero container" aria-labelledby="hero-h">
        <div className="hero-text">
          <h1 id="hero-h" className="hero-h">
            <span>Love,</span> <span>Truth</span> <span>&amp; Joy.</span>
          </h1>
          <p className="hero-p">A CBSE school in Chedra, Bishnugarh, from LKG to Class&nbsp;X.</p>
          {/* Works without JavaScript: a plain GET to the admissions page with the class chosen. */}
          <form className="pick" action="/admissions" method="get">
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
          <a className="hero-call" href={tel(SCHOOL.phones[0]!)}>
            Or call the office on {SCHOOL.phones[0]}
          </a>
        </div>
        <HeroPanels
          panels={[
            { label: 'Assembly', note: 'Every school day begins together', photo: PHOTOS.assembly },
            {
              label: 'Library',
              note: 'Shelves of books and reading tables',
              photo: PHOTOS.library,
            },
            { label: 'Computers', note: 'A laboratory with internet', photo: PHOTOS.computerLab },
            {
              label: 'Science',
              note: 'Models and specimens for practicals',
              photo: PHOTOS.scienceLab,
            },
          ]}
        />
      </section>

      {/* ---------------------------------------------------------------- facts */}
      <section className="facts-band container" aria-labelledby="facts-h">
        <h2 id="facts-h" className="facts-h">
          Affiliated to CBSE, no.&nbsp;{SCHOOL.affiliationNo}.
        </h2>
        <dl className="facts">
          {STATS.map((s) => (
            <div key={s.label}>
              <dt>{s.label}</dt>
              <dd className="num">
                {s.value}
                {s.unit && <small> {s.unit}</small>}
              </dd>
            </div>
          ))}
        </dl>
      </section>

      {/* ---------------------------------------------------------------- principal */}
      <section className="band band-navy" aria-labelledby="pr-h">
        <div className="container principal">
          <Pic
            photo={PEOPLE.principal.photo}
            sizes="(max-width: 48rem) 60vw, 304px"
            className="principal-photo"
          />
          <div>
            <h2 id="pr-h" className="sec-h">
              From the Principal
            </h2>
            <blockquote className="quote">
              <p>{PEOPLE.principal.message[0]}</p>
            </blockquote>
            <p className="sig">
              {PEOPLE.principal.name}, {PEOPLE.principal.qual}
            </p>
            <Link className="link-on-dark" href="/about#leaders">
              Read the full message
            </Link>
          </div>
        </div>
      </section>

      {/* ---------------------------------------------------------------- classes */}
      <section className="band container" aria-labelledby="cl-h">
        <div className="sec-top">
          <h2 id="cl-h" className="sec-h">
            Four stages, one school.
          </h2>
          <Link className="more" href="/academics">
            Academics, rules and uniform
          </Link>
        </div>
        <ol className="stages">
          {STAGES.map((s) => (
            <li key={s.name}>
              <h3>{s.name}</h3>
              <p className="stage-c">{s.classes}</p>
              <p>{s.text}</p>
            </li>
          ))}
        </ol>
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
