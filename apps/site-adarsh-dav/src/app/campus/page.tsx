import type { Metadata } from 'next';
import { PageHead } from '@/components/page-head';
import { Pic } from '@/components/pic';
import { DISCLOSURE, FACILITIES, PHOTOS, SCHOOL } from '@/content';

export const metadata: Metadata = {
  title: 'Campus and facilities',
  description: `The campus of ${SCHOOL.name} on Block Road, Chedra: library, computer and science laboratories, playground and classrooms.`,
  alternates: { canonical: '/campus' },
};

// Campus facts from the CBSE disclosure, by label.
const FACT_LABELS = [
  'Campus area',
  'Classrooms',
  'Laboratories (incl. computer)',
  'Internet',
  'Toilets',
];

export default function Campus() {
  const facts = DISCLOSURE.facts.filter(([k]) => FACT_LABELS.includes(k));
  return (
    <>
      <PageHead title="A big, secure campus on Block Road." photo={PHOTOS.assembly2}>
        Classrooms, laboratories, a library and a large playground in Chedra, Bishnugarh.
      </PageHead>

      <section className="band container" aria-labelledby="fa-h">
        <h2 id="fa-h" className="sec-h">
          Where children learn
        </h2>
        <ul className="feature-list">
          {FACILITIES.map((f) => (
            <li key={f.name}>
              <Pic photo={f.photo} sizes="(max-width: 48rem) 92vw, 50vw" />
              <div>
                <h3>{f.name}</h3>
                <p>{f.text}</p>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section className="band band-soft" aria-labelledby="cf-h">
        <div className="container two-col">
          <div>
            <h2 id="cf-h" className="sec-h">
              The campus in numbers
            </h2>
            <p className="sec-note">From the school’s CBSE mandatory disclosure.</p>
          </div>
          <dl className="kv">
            {facts.map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      <section className="band container" aria-labelledby="gl-h">
        <h2 id="gl-h" className="sec-h">
          The school gate and building
        </h2>
        <div className="pair">
          <Pic photo={PHOTOS.gate} sizes="(max-width: 48rem) 92vw, 50vw" />
          <Pic photo={PHOTOS.building} sizes="(max-width: 48rem) 92vw, 50vw" />
        </div>
      </section>
    </>
  );
}
