import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import '@fontsource-variable/inter';
import '@fontsource-variable/inter-tight';
import './globals.css';
import { SCHOOL } from '@/content';

const SITE = process.env.NEXT_PUBLIC_SITE_URL ?? 'https://www.adarshdav.com';

export const metadata: Metadata = {
  metadataBase: new URL(SITE),
  title: `${SCHOOL.name}, Bishnugarh — CBSE school, LKG to Class X`,
  description: `${SCHOOL.name}, Chedra, Bishnugarh (Hazaribag, Jharkhand). CBSE affiliated (No. ${SCHOOL.affiliationNo}), LKG to Class X. Value-based education rooted in Vedic heritage. Admissions open.`,
  alternates: { canonical: '/' },
  openGraph: {
    type: 'website',
    title: SCHOOL.name,
    description: `CBSE school in Bishnugarh, Hazaribag — LKG to Class X. Motto: ${SCHOOL.motto}.`,
    url: SITE,
    images: [{ url: SCHOOL.logo }],
  },
  icons: { icon: SCHOOL.logo },
};

export const viewport: Viewport = { themeColor: '#f4f1ea' };

const jsonLd = {
  '@context': 'https://schema.org',
  '@type': 'School',
  name: SCHOOL.name,
  url: SITE,
  logo: SCHOOL.logo,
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
    <html lang="en">
      <body>
        {children}
        <script
          type="application/ld+json"
          // JSON from our own constants only.
          dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }}
        />
      </body>
    </html>
  );
}
