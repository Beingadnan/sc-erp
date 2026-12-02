import type { Metadata, Viewport } from 'next';
import { Figtree, Urbanist } from 'next/font/google';
import type { ReactNode } from 'react';
import './globals.css';
import { SiteFooter } from '@/site/components/site-footer';
import { SiteHeader } from '@/site/components/site-header';
import { SCHOOL } from '@/site/content';

// Fonts are downloaded at build time and served from this site (no request to Google from visitors).
const display = Urbanist({
  subsets: ['latin'],
  weight: ['300', '600', '700', '800'],
  variable: '--f-display',
});
const body = Figtree({ subsets: ['latin'], weight: ['400', '500', '600'], variable: '--f-body' });

const SITE = process.env.NEXT_PUBLIC_SITE_URL ?? 'https://www.adarshdav.com';

export const metadata: Metadata = {
  metadataBase: new URL(SITE),
  title: {
    default: `${SCHOOL.name}, Bishnugarh: CBSE school, LKG to Class X`,
    template: `%s · ${SCHOOL.name}`,
  },
  description: `${SCHOOL.name}, Chedra, Bishnugarh (Hazaribag, Jharkhand). CBSE affiliated (No. ${SCHOOL.affiliationNo}), LKG to Class X. Value-based education rooted in Vedic heritage. Admissions open.`,
  alternates: { canonical: '/' },
  openGraph: {
    type: 'website',
    siteName: SCHOOL.name,
    title: SCHOOL.name,
    description: `CBSE school in Bishnugarh, Hazaribag. LKG to Class X. Motto: ${SCHOOL.motto}.`,
    url: SITE,
    images: [{ url: '/photos/campus-assembly-1672.webp', width: 1672, height: 941 }],
  },
  icons: { icon: SCHOOL.emblem },
};

export const viewport: Viewport = { themeColor: '#fdbb16' };

const jsonLd = {
  '@context': 'https://schema.org',
  '@type': 'School',
  name: SCHOOL.name,
  url: SITE,
  logo: `${SITE}${SCHOOL.emblem}`,
  image: `${SITE}/photos/campus-courtyard-1537.webp`,
  email: SCHOOL.emails[0],
  telephone: SCHOOL.phones[0],
  address: {
    '@type': 'PostalAddress',
    streetAddress: 'Block Road, Chedra',
    addressLocality: 'Bishnugarh',
    addressRegion: 'Jharkhand',
    postalCode: '825312',
    addressCountry: 'IN',
  },
  openingHours: 'Mo-Sa 08:00-14:00',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${display.variable} ${body.variable}`}>
      <body>
        <a className="skip" href="#main">
          Skip to content
        </a>
        <SiteHeader />
        <main id="main">{children}</main>
        <SiteFooter />
        <script
          type="application/ld+json"
          // JSON from our own constants only.
          dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }}
        />
      </body>
    </html>
  );
}
