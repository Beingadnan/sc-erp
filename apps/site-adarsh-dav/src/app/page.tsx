import { BookOrbit } from '@/components/book-orbit';
import { EnquiryForm } from '@/components/enquiry-form';
import { Reveal } from '@/components/reveal';
import {
  DISCLOSURE,
  GALLERY,
  MISSION,
  PEOPLE,
  RULES,
  SCHOOL,
  STATS,
  UNIFORM,
  VISION,
} from '@/content';

const NAV = [
  ['about', 'About'],
  ['leaders', 'People'],
  ['academics', 'Academics'],
  ['campus', 'Campus'],
  ['admissions', 'Admissions'],
  ['contact', 'Contact'],
] as const;

/** Small external-link arrow, drawn (not a text glyph). */
function Arrow() {
  return (
    <svg className="arrow" viewBox="0 0 16 16" aria-hidden>
      <path d="M5 11 11 5M6 5h5v5" />
    </svg>
  );
}

function Heading({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="sec-head" data-reveal>
      <h2>{title}</h2>
      {children && <p className="lead">{children}</p>}
    </div>
  );
}

export default function Home() {
  return (
    <main id="top">
      <BookOrbit />

      <nav className="sticky-nav" aria-label="Sections">
        <a href="#top" className="sn-brand">
          <img src={SCHOOL.logo} alt="" height={26} referrerPolicy="no-referrer" />
          <span>Adarsh D.A.V.</span>
        </a>
        <div className="sn-links">
          {NAV.map(([id, label]) => (
            <a key={id} href={`#${id}`}>
              {label}
            </a>
          ))}
        </div>
        <a href="#admissions" className="pill pill-dark sn-cta" aria-label="Admission enquiry">
          Enquire
        </a>
      </nav>

      {/* ------------------------------------------------------------------ about */}
      <section id="about" className="sec">
        <Heading title="Rooted in heritage. Ready for tomorrow.">
          {SCHOOL.name} in {SCHOOL.place} gives value-based education drawn from our ancient Vedic
          heritage, while keeping pace with modern learning — from LKG to the Class X board exam.
        </Heading>
        <div className="motto" data-reveal>
          {['Love', 'Truth', 'Joy'].map((w, i) => (
            <span key={w} style={{ transitionDelay: `${i * 120}ms` }}>
              {w}
            </span>
          ))}
          <small>Our motto — kept in mind by every student and teacher, every day.</small>
        </div>
        <div className="vm">
          <article data-reveal>
            <h3>Vision</h3>
            <p>{VISION}</p>
          </article>
          <article data-reveal>
            <h3>Mission</h3>
            <p>{MISSION}</p>
          </article>
        </div>
      </section>

      {/* ------------------------------------------------------------------ leaders */}
      <section id="leaders" className="sec sec-dark">
        <Heading title="Led with care." />
        <div className="leaders">
          {[PEOPLE.principal, PEOPLE.secretary].map((p) => (
            <article key={p.name} className="leader" data-reveal>
              <div className="leader-photo">
                <img src={p.photo} alt={p.name} loading="lazy" referrerPolicy="no-referrer" />
              </div>
              <div>
                <h3 className="leader-h">{p.role}’s message</h3>
                {p.message.map((m) => (
                  <p key={m} className="quote">
                    {m}
                  </p>
                ))}
                <p className="sig">
                  {p.name}
                  {p.qual && <span> · {p.qual}</span>}
                </p>
              </div>
            </article>
          ))}
        </div>
        <div className="faculty" data-reveal>
          <div className="faculty-count">
            <b>{PEOPLE.staff.total}</b>
            <span>
              teachers — {PEOPLE.staff.tgt} trained graduate (TGT) and {PEOPLE.staff.prt} primary
              (PRT)
            </span>
          </div>
          {PEOPLE.faculty.map((t) => (
            <div key={t.name} className="teacher">
              {t.photo ? (
                <img src={t.photo} alt={t.name} loading="lazy" referrerPolicy="no-referrer" />
              ) : (
                <span className="initials" aria-hidden>
                  {t.name
                    .split(' ')
                    .map((w) => w[0])
                    .slice(0, 2)
                    .join('')}
                </span>
              )}
              <p>
                <b>{t.name}</b>
                <span>{t.role}</span>
                {t.qual && <small>{t.qual}</small>}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* ------------------------------------------------------------------ academics */}
      <section id="academics" className="sec">
        <Heading title="LKG to Class X, on the CBSE curriculum.">
          Affiliated to the Central Board of Secondary Education (Affiliation No.{' '}
          {SCHOOL.affiliationNo}, School Code {SCHOOL.schoolCode}).
        </Heading>
        <ol className="stages" data-reveal>
          {[
            ['Pre-primary', 'LKG · UKG', 'Play, stories, rhymes and first letters and numbers.'],
            ['Primary', 'Classes I–V', 'Reading, writing, numbers and curiosity about the world.'],
            ['Middle', 'Classes VI–VIII', 'Subjects in depth, labs, computers and projects.'],
            ['Secondary', 'Classes IX–X', 'Preparation for the CBSE Class X board examination.'],
          ].map(([t, c, d], i) => (
            <li key={t} style={{ transitionDelay: `${i * 90}ms` }}>
              <span className="n">0{i + 1}</span>
              <b>{t}</b>
              <span className="c">{c}</span>
              <p>{d}</p>
            </li>
          ))}
        </ol>
      </section>

      {/* ------------------------------------------------------------------ campus */}
      <section id="campus" className="sec sec-cream">
        <Heading title="Room to learn, room to play.">
          A large, secured campus on Block Road with a big playground and play equipment, internet,
          computer and science laboratories.
        </Heading>
        <div className="stats">
          {STATS.map((s, i) => (
            <div
              key={s.label}
              className="stat"
              data-reveal
              style={{ transitionDelay: `${i * 80}ms` }}
            >
              <b>
                {s.value}
                {s.unit && <small>{s.unit}</small>}
              </b>
              <span>{s.label}</span>
            </div>
          ))}
        </div>
        <div id="gallery" className="gallery">
          {GALLERY.map((src, i) => (
            <figure key={src} data-reveal style={{ transitionDelay: `${(i % 4) * 70}ms` }}>
              <img
                src={src}
                alt={`Life at ${SCHOOL.shortName}, photo ${i + 1}`}
                loading="lazy"
                referrerPolicy="no-referrer"
              />
            </figure>
          ))}
        </div>
      </section>

      {/* ------------------------------------------------------------------ rules */}
      <section id="rules" className="sec">
        <Heading title="Rules and uniform." />
        <div className="two">
          <ol className="rules" data-reveal>
            {RULES.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ol>
          <div className="uniform" data-reveal>
            <h3>Uniform</h3>
            <p className="u-note">{UNIFORM.note}</p>
            <dl>
              <dt>Girls</dt>
              <dd>{UNIFORM.girls}</dd>
              <dt>Boys</dt>
              <dd>{UNIFORM.boys}</dd>
              <dt>Winter</dt>
              <dd>{UNIFORM.winter}</dd>
            </dl>
          </div>
        </div>
      </section>

      {/* ------------------------------------------------------------------ admissions */}
      <section id="admissions" className="sec sec-dark">
        <div className="two">
          <div data-reveal>
            <h2 className="big-h">Begin at Adarsh D.A.V.</h2>
            <p className="lead">Admissions are open for LKG to Class IX.</p>
            <ol className="steps">
              <li>Send an enquiry here — the office calls you back.</li>
              <li>Collect the prospectus and admission form from the school office.</li>
              <li>Submit the form with the required documents within two days.</li>
            </ol>
            <p className="muted">
              Office hours: {SCHOOL.hours}. Call {SCHOOL.phones[0]}.
            </p>
          </div>
          <div data-reveal>
            <EnquiryForm />
          </div>
        </div>
      </section>

      {/* ------------------------------------------------------------------ disclosure */}
      <section id="disclosure" className="sec">
        <Heading title="Mandatory public disclosure." />
        <div className="two">
          <dl className="facts" data-reveal>
            {DISCLOSURE.facts.map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
          <ul className="docs" data-reveal>
            {DISCLOSURE.documents.map(([k, href]) => (
              <li key={k}>
                <a href={href} target="_blank" rel="noopener noreferrer">
                  {k}
                  <span>
                    PDF <Arrow />
                  </span>
                </a>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* ------------------------------------------------------------------ contact */}
      <footer id="contact" className="footer">
        <div className="f-grid">
          <div>
            <img src={SCHOOL.logo} alt={SCHOOL.name} height={44} referrerPolicy="no-referrer" />
            <p className="f-name">{SCHOOL.name}</p>
            <p className="muted">{SCHOOL.motto}</p>
          </div>
          <div>
            <h3>Visit</h3>
            <p>{SCHOOL.address}</p>
            <a href={SCHOOL.mapUrl} target="_blank" rel="noopener noreferrer">
              Open in Maps <Arrow />
            </a>
          </div>
          <div>
            <h3>Call or write</h3>
            {SCHOOL.phones.map((p) => (
              <a key={p} href={`tel:${p.replace(/\s/g, '')}`}>
                {p}
              </a>
            ))}
            {SCHOOL.emails.map((e) => (
              <a key={e} href={`mailto:${e}`}>
                {e}
              </a>
            ))}
          </div>
          <div>
            <h3>Hours</h3>
            <p>{SCHOOL.hours}</p>
          </div>
        </div>
        <p className="f-foot">
          © {new Date().getFullYear()} {SCHOOL.name}, Bishnugarh · CBSE Affiliation No.{' '}
          {SCHOOL.affiliationNo}
        </p>
      </footer>
      <Reveal />
    </main>
  );
}
