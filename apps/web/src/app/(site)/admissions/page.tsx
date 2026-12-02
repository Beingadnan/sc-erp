import type { Metadata } from 'next';
import { EnquiryForm } from '@/site/components/enquiry-form';
import { ADMISSION_CLASSES, ADMISSION_STEPS, DISCLOSURE, PHOTOS, SCHOOL } from '@/site/content';

export const metadata: Metadata = {
  title: 'Admissions',
  description: `Admissions at ${SCHOOL.name}, Bishnugarh, for LKG to Class IX: how to apply, the fee structure and an online enquiry form.`,
  alternates: { canonical: '/admissions' },
};

const doc = (label: string) => DISCLOSURE.documents.find(([k]) => k === label)?.[1];
const tel = (p: string) => `tel:${p.replace(/\s/g, '')}`;

export default async function Admissions({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const asked = typeof sp.class === 'string' ? sp.class : '';
  // Only a class from our own list is used to fill the form or the heading.
  const defaultClass = ADMISSION_CLASSES.includes(asked) ? asked : '';
  const fees = doc('Fee structure');
  const calendar = doc('Annual academic calendar');
  const bg = PHOTOS.gate;

  return (
    <section className="adm" aria-labelledby="adm-h">
      <img
        className="adm-bg"
        src={`${bg.src}-${Math.max(...bg.widths)}.webp`}
        srcSet={bg.widths.map((w) => `${bg.src}-${w}.webp ${w}w`).join(', ')}
        sizes="100vw"
        width={bg.w}
        height={bg.h}
        alt=""
        fetchPriority="high"
      />
      <div className="container adm-grid">
        <header className="adm-head">
          <h1 id="adm-h" className="adm-h">
            {defaultClass ? (
              <>
                Admission enquiry for <span className="adm-class">{defaultClass}</span>.
              </>
            ) : (
              <>Admissions for LKG to Class&nbsp;IX.</>
            )}
          </h1>
          <p className="adm-lead">
            Send the form and the school office will call you back. Or call{' '}
            <a href={tel(SCHOOL.phones[0]!)}>{SCHOOL.phones[0]}</a>.
          </p>
        </header>

        <div id="enquire" className="form-card adm-form">
          <h2 className="form-h">Admission enquiry</h2>
          <EnquiryForm defaultClass={defaultClass} />
        </div>

        <div className="adm-steps">
          <h2 className="adm-steps-h">How to apply</h2>
          <ol className="steps-list">
            {ADMISSION_STEPS.map(([t, d]) => (
              <li key={t}>
                <h3>{t}</h3>
                <p>{d}</p>
              </li>
            ))}
          </ol>
          <ul className="doc-links">
            {fees && (
              <li>
                <a href={fees} target="_blank" rel="noopener noreferrer">
                  Fee structure (PDF)
                </a>
              </li>
            )}
            {calendar && (
              <li>
                <a href={calendar} target="_blank" rel="noopener noreferrer">
                  Academic calendar (PDF)
                </a>
              </li>
            )}
          </ul>
          <p className="adm-hours">Office hours: {SCHOOL.hours}.</p>
        </div>
      </div>
    </section>
  );
}
