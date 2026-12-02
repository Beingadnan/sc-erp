import type { Metadata } from 'next';
import Link from 'next/link';
import { PEOPLE, PHOTOS, RULES, SCHOOL, STAGES, UNIFORM } from '@/site/content';

export const metadata: Metadata = {
  title: 'Academics',
  description: `CBSE curriculum from LKG to Class X at ${SCHOOL.name}, Bishnugarh: the four stages, school rules and uniform.`,
  alternates: { canonical: '/academics' },
};

/** Swatch colours named in the school's uniform rules. */
const SW = {
  white: 'var(--color-sw-white)',
  brown: 'var(--color-sw-brown)',
  black: 'var(--color-sw-black)',
  grey: 'var(--color-sw-grey)',
};

const UNIFORM_CARDS: Array<{
  title: string;
  text: string;
  swatches: Array<{ label: string; color: string; check?: boolean }>;
}> = [
  {
    title: 'Girls',
    text: UNIFORM.girls,
    swatches: [
      { label: 'White shirt', color: SW.white },
      { label: 'Checked skirt', color: SW.white, check: true },
      { label: 'Brown socks', color: SW.brown },
      { label: 'Black shoes', color: SW.black },
    ],
  },
  {
    title: 'Boys',
    text: UNIFORM.boys,
    swatches: [
      { label: 'White shirt', color: SW.white },
      { label: 'Brown checked pants', color: SW.brown, check: true },
      { label: 'Grey socks', color: SW.grey },
      { label: 'Black shoes', color: SW.black },
    ],
  },
  {
    title: 'Winter',
    text: UNIFORM.winter,
    swatches: [{ label: 'Brown sweater', color: SW.brown }],
  },
];

export default function Academics() {
  const bg = PHOTOS.assembly;
  return (
    <>
      <section className="ac-head" aria-labelledby="ac-h">
        <div className="container ac-head-in">
          <div>
            <h1 id="ac-h" className="ac-h">
              LKG to Class&nbsp;X, on the CBSE curriculum.
            </h1>
            <p className="adm-lead">
              Affiliated to the Central Board of Secondary Education, from the first day of LKG to
              the Class X board examination.
            </p>
            <dl className="fy-stats ac-facts">
              <div>
                <dt>CBSE affiliation</dt>
                <dd className="num">{SCHOOL.affiliationNo}</dd>
              </div>
              <div>
                <dt>School code</dt>
                <dd className="num">{SCHOOL.schoolCode}</dd>
              </div>
              <div>
                <dt>Teachers</dt>
                <dd className="num">{PEOPLE.staff.total}</dd>
              </div>
            </dl>
          </div>
          <figure className="ac-photo">
            <img
              src={`${bg.src}-${Math.max(...bg.widths)}.webp`}
              srcSet={bg.widths.map((w) => `${bg.src}-${w}.webp ${w}w`).join(', ')}
              sizes="(max-width: 62rem) 92vw, 50vw"
              width={bg.w}
              height={bg.h}
              alt={bg.alt}
              fetchPriority="high"
            />
            <figcaption>Morning prayer on the school ground</figcaption>
          </figure>
        </div>
      </section>

      <section className="band container ladder-sec" aria-labelledby="st-h">
        <div className="sec-top">
          <h2 id="st-h" className="sec-h">
            Four stages, one school.
          </h2>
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
      </section>

      <section className="band band-soft" aria-labelledby="ru-h">
        <div className="container">
          <div className="sec-top">
            <h2 id="ru-h" className="sec-h">
              School rules.
            </h2>
            <p className="sec-note">Simple rules that keep every day calm and safe.</p>
          </div>
          <ol className="rule-cards">
            {RULES.map((r) => (
              <li key={r}>
                <p>{r}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="band container" aria-labelledby="un-h">
        <div className="sec-top">
          <h2 id="un-h" className="sec-h">
            Uniform.
          </h2>
          <p className="sec-note">{UNIFORM.note}</p>
        </div>
        <ul className="uni-cards">
          {UNIFORM_CARDS.map((u) => (
            <li key={u.title}>
              <ul className="uni-sw" aria-label={`${u.title} uniform colours`}>
                {u.swatches.map((s) => (
                  <li key={s.label}>
                    <span
                      className={s.check ? 'uni-dot uni-check' : 'uni-dot'}
                      style={{ ['--sw' as string]: s.color }}
                      aria-hidden
                    />
                    {s.label}
                  </li>
                ))}
              </ul>
              <h3>{u.title}</h3>
              <p>{u.text}</p>
            </li>
          ))}
        </ul>
      </section>

      <section className="band band-accent" aria-labelledby="ac-cta">
        <div className="container see">
          <h2 id="ac-cta" className="admit-h">
            Admissions open for LKG to Class&nbsp;IX.
          </h2>
          <div className="see-actions">
            <Link className="btn btn-ink btn-lg" href="/admissions#enquire">
              Send an enquiry
            </Link>
          </div>
        </div>
      </section>
    </>
  );
}
