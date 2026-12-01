import type { Metadata } from 'next';
import { PageHead } from '@/components/page-head';
import { Pic } from '@/components/pic';
import { MISSION, PEOPLE, PHOTOS, SCHOOL, VISION } from '@/content';

export const metadata: Metadata = {
  title: 'About the school',
  description: `${SCHOOL.name}: our motto, vision and mission, messages from the Principal and the Secretary, and our teachers.`,
  alternates: { canonical: '/about' },
};

const initials = (name: string) =>
  name
    .split(' ')
    .map((w) => w[0])
    .slice(0, 2)
    .join('');

export default function About() {
  return (
    <>
      <PageHead title="Rooted in heritage, ready for tomorrow." photo={PHOTOS.building}>
        {SCHOOL.name} gives value-based education drawn from our Vedic heritage, in step with modern
        learning.
      </PageHead>

      <section className="band container" aria-labelledby="motto-h">
        <h2 id="motto-h" className="sec-h">
          Our motto: {SCHOOL.motto}.
        </h2>
        <div className="two-col">
          <div className="vm">
            <h3>Vision</h3>
            <p>{VISION}</p>
          </div>
          <div className="vm">
            <h3>Mission</h3>
            <p>{MISSION}</p>
          </div>
        </div>
      </section>

      <section id="leaders" className="band band-navy" aria-labelledby="ld-h">
        <div className="container">
          <h2 id="ld-h" className="sec-h">
            Messages from our leaders
          </h2>
          <div className="leaders">
            {[PEOPLE.principal, PEOPLE.secretary].map((p) => (
              <article key={p.name} className="leader">
                <Pic photo={p.photo} sizes="160px" className="leader-photo" />
                <div>
                  <h3>{p.name}</h3>
                  <p className="leader-role">
                    {p.role}
                    {p.qual && `, ${p.qual}`}
                  </p>
                  {p.message.map((m) => (
                    <p key={m}>{m}</p>
                  ))}
                </div>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="band container" aria-labelledby="tc-h">
        <div className="sec-top">
          <h2 id="tc-h" className="sec-h">
            {PEOPLE.staff.total} teachers.
          </h2>
          <p className="sec-note">
            {PEOPLE.staff.tgt} trained graduate teachers and {PEOPLE.staff.prt} primary teachers,
            with a special educator and a counsellor.
          </p>
        </div>
        <Pic photo={PHOTOS.staff} sizes="(max-width: 80rem) 92vw, 1200px" className="wide-photo" />
        <ul className="people">
          {PEOPLE.faculty.map((t) => (
            <li key={t.name}>
              {t.photo ? (
                <Pic photo={t.photo} sizes="72px" />
              ) : (
                <span className="initials" aria-hidden>
                  {initials(t.name)}
                </span>
              )}
              <p>
                <b>{t.name}</b>
                <span>{t.role}</span>
                {t.qual && <span>{t.qual}</span>}
              </p>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
