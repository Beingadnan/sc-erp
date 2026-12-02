import type { Metadata } from 'next';
import { EnquiryForm } from '@/site/components/enquiry-form';
import { PageHead } from '@/site/components/page-head';
import { PEOPLE, SCHOOL } from '@/site/content';

export const metadata: Metadata = {
  title: 'Contact',
  description: `Address, phone numbers, email and office hours of ${SCHOOL.name}, Block Road, Chedra, Bishnugarh, Hazaribag.`,
  alternates: { canonical: '/contact' },
};

const tel = (p: string) => `tel:${p.replace(/\s/g, '')}`;

export default function Contact() {
  return (
    <>
      <PageHead title="Visit, call or write.">Office hours: {SCHOOL.hours}.</PageHead>
      <section className="band container admissions" aria-label="Contact details">
        <div>
          <dl className="kv kv-big">
            <div>
              <dt>Address</dt>
              <dd>
                {SCHOOL.address}
                <a href={SCHOOL.mapUrl} target="_blank" rel="noopener noreferrer">
                  Directions in Google Maps
                </a>
              </dd>
            </div>
            <div>
              <dt>School</dt>
              <dd>
                {SCHOOL.phones.map((p) => (
                  <a key={p} href={tel(p)}>
                    {p}
                  </a>
                ))}
              </dd>
            </div>
            <div>
              <dt>Office</dt>
              <dd>
                <a href={tel(SCHOOL.officePhone)}>{SCHOOL.officePhone}</a>
              </dd>
            </div>
            <div>
              <dt>Secretary</dt>
              <dd>
                <a href={tel(PEOPLE.secretary.phone)}>{PEOPLE.secretary.phone}</a>
              </dd>
            </div>
            <div>
              <dt>Email</dt>
              <dd>
                {SCHOOL.emails.map((e) => (
                  <a key={e} href={`mailto:${e}`} className="mail">
                    {e}
                  </a>
                ))}
              </dd>
            </div>
          </dl>
        </div>
        <div id="enquire" className="form-card">
          <h2 className="form-h">Ask about admission</h2>
          <EnquiryForm />
        </div>
      </section>
    </>
  );
}
