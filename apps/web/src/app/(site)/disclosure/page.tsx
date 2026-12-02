import type { Metadata } from 'next';
import { PageHead } from '@/site/components/page-head';
import { DISCLOSURE, SCHOOL } from '@/site/content';

export const metadata: Metadata = {
  title: 'CBSE mandatory public disclosure',
  description: `CBSE mandatory public disclosure of ${SCHOOL.name}, affiliation no. ${SCHOOL.affiliationNo}: school details and documents.`,
  alternates: { canonical: '/disclosure' },
};

export default function Disclosure() {
  return (
    <>
      <PageHead title="Mandatory public disclosure.">
        The details and documents CBSE asks every affiliated school to publish.
      </PageHead>
      <section className="band container two-col" aria-label="Disclosure">
        <div>
          <h2 className="sec-h">School details</h2>
          <dl className="kv">
            {DISCLOSURE.facts.map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
        </div>
        <div>
          <h2 className="sec-h">Documents</h2>
          <ul className="docs">
            {DISCLOSURE.documents.map(([k, href]) => (
              <li key={k}>
                <a href={href} target="_blank" rel="noopener noreferrer">
                  {k}
                  <span className="docs-type">PDF</span>
                </a>
              </li>
            ))}
          </ul>
        </div>
      </section>
    </>
  );
}
