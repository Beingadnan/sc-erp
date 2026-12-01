import type { Metadata } from 'next';
import { EnquiryForm } from '@/components/enquiry-form';
import { PageHead } from '@/components/page-head';
import { ADMISSION_CLASSES, ADMISSION_STEPS, DISCLOSURE, SCHOOL } from '@/content';

export const metadata: Metadata = {
  title: 'Admissions',
  description: `Admissions at ${SCHOOL.name}, Bishnugarh, for LKG to Class IX: how to apply, the fee structure and an online enquiry form.`,
  alternates: { canonical: '/admissions' },
};

const doc = (label: string) => DISCLOSURE.documents.find(([k]) => k === label)?.[1];

export default async function Admissions({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const asked = typeof sp.class === 'string' ? sp.class : '';
  // Only a class from our own list is used to fill the form.
  const defaultClass = ADMISSION_CLASSES.includes(asked) ? asked : '';
  const fees = doc('Fee structure');
  const calendar = doc('Annual academic calendar');

  return (
    <>
      <PageHead title="Admissions for LKG to Class IX.">
        Send an enquiry and the school office will call you back.
      </PageHead>

      <section className="band container admissions" aria-labelledby="how-h">
        <div>
          <h2 id="how-h" className="sec-h">
            How to apply
          </h2>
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
                  Annual academic calendar (PDF)
                </a>
              </li>
            )}
          </ul>
          <p className="sec-note">Office hours: {SCHOOL.hours}.</p>
        </div>
        <div id="enquire" className="form-card">
          <h2 className="form-h">Admission enquiry</h2>
          <EnquiryForm defaultClass={defaultClass} />
        </div>
      </section>
    </>
  );
}
