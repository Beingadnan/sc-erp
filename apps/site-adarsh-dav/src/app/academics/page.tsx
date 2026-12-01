import type { Metadata } from 'next';
import { PageHead } from '@/components/page-head';
import { RULES, SCHOOL, STAGES, UNIFORM } from '@/content';

export const metadata: Metadata = {
  title: 'Academics',
  description: `CBSE curriculum from LKG to Class X at ${SCHOOL.name}, Bishnugarh: the four stages, school rules and uniform.`,
  alternates: { canonical: '/academics' },
};

export default function Academics() {
  return (
    <>
      <PageHead title="LKG to Class X, on the CBSE curriculum.">
        Affiliated to the Central Board of Secondary Education, affiliation no.{' '}
        {SCHOOL.affiliationNo}, school code {SCHOOL.schoolCode}.
      </PageHead>

      <section className="band container" aria-labelledby="st-h">
        <h2 id="st-h" className="sec-h">
          Four stages
        </h2>
        <ol className="stages stages-big">
          {STAGES.map((s) => (
            <li key={s.name}>
              <h3>{s.name}</h3>
              <p className="stage-c">{s.classes}</p>
              <p>{s.text}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="band band-soft" aria-labelledby="ru-h">
        <div className="container two-col">
          <div>
            <h2 id="ru-h" className="sec-h">
              School rules
            </h2>
            <ol className="rules">
              {RULES.map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ol>
          </div>
          <div>
            <h2 className="sec-h">Uniform</h2>
            <p className="sec-note">{UNIFORM.note}</p>
            <dl className="uniform">
              <div>
                <dt>Girls</dt>
                <dd>{UNIFORM.girls}</dd>
              </div>
              <div>
                <dt>Boys</dt>
                <dd>{UNIFORM.boys}</dd>
              </div>
              <div>
                <dt>Winter</dt>
                <dd>{UNIFORM.winter}</dd>
              </div>
            </dl>
          </div>
        </div>
      </section>
    </>
  );
}
