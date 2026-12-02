import Link from 'next/link';
import { NAV, SCHOOL } from '@/site/content';

const tel = (p: string) => `tel:${p.replace(/\s/g, '')}`;

export function SiteFooter() {
  return (
    <>
      <footer className="ftr">
        <div className="container ftr-grid">
          <div className="ftr-brand">
            <span className="ftr-emblem">
              <img src={SCHOOL.emblem} alt="" width={40} height={38} />
            </span>
            <p className="ftr-name">{SCHOOL.name}</p>
            <p className="ftr-motto">{SCHOOL.motto}</p>
          </div>
          <div>
            <h2 className="ftr-h">Visit</h2>
            <p>{SCHOOL.address}</p>
            <a href={SCHOOL.mapUrl} target="_blank" rel="noopener noreferrer">
              Open in Google Maps
            </a>
          </div>
          <div>
            <h2 className="ftr-h">Call or write</h2>
            {SCHOOL.phones.map((p) => (
              <a key={p} href={tel(p)}>
                {p}
              </a>
            ))}
            {SCHOOL.emails.map((e) => (
              <a key={e} href={`mailto:${e}`} className="ftr-mail">
                {e}
              </a>
            ))}
          </div>
          <nav aria-label="Footer">
            <h2 className="ftr-h">Pages</h2>
            {NAV.map((n) => (
              <Link key={n.href} href={n.href}>
                {n.label}
              </Link>
            ))}
            <Link href="/disclosure">CBSE mandatory disclosure</Link>
          </nav>
        </div>
        <div className="container ftr-base">
          <p>
            © {new Date().getFullYear()} {SCHOOL.name}
          </p>
          <p>
            CBSE affiliation no. {SCHOOL.affiliationNo}, school code {SCHOOL.schoolCode}
          </p>
        </div>
      </footer>

      {/* Phones: the two things parents most often want, always in reach. */}
      <div className="phone-bar">
        <a className="btn btn-quiet" href={tel(SCHOOL.phones[0]!)}>
          Call the office
        </a>
        <Link className="btn btn-accent" href="/admissions#enquire">
          Admission enquiry
        </Link>
      </div>
    </>
  );
}
