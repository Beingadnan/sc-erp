'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { ERP_LOGIN_URL, NAV, SCHOOL } from '@/site/content';

/** Top bar: emblem and name, the five pages, and the admission button. A menu on phones. */
export function SiteHeader() {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  // On the home page the header starts transparent over the hero photo and turns white on scroll.
  const [atTop, setAtTop] = useState(true);
  useEffect(() => {
    const onScroll = () => setAtTop(window.scrollY < 8);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);
  const over = path === '/' && atTop && !open;
  const toggle = useRef<HTMLButtonElement>(null);

  // Close the phone menu after navigating, and on Escape.
  useEffect(() => setOpen(false), [path]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        toggle.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const isHere = (href: string) => path === href || path.startsWith(`${href}/`);

  return (
    <header className={over ? 'hdr is-over' : 'hdr'}>
      <div className="container hdr-row">
        <Link href="/" className="brand" aria-label={`${SCHOOL.name}, home`}>
          <img src={SCHOOL.emblem} alt="" width={36} height={34} />
          <span className="brand-name">
            Adarsh D.A.V.
            <small>Public School, Bishnugarh</small>
          </span>
        </Link>

        <nav className="hdr-nav" aria-label="Main">
          {NAV.map((n) => (
            <Link key={n.href} href={n.href} aria-current={isHere(n.href) ? 'page' : undefined}>
              {n.label}
            </Link>
          ))}
        </nav>

        <div className="hdr-actions">
          {ERP_LOGIN_URL && (
            <a className="hdr-login" href={ERP_LOGIN_URL}>
              Parent login
            </a>
          )}
          <Link className="btn btn-accent" href="/admissions">
            Apply now
          </Link>
          <button
            ref={toggle}
            type="button"
            className="menu-btn"
            aria-expanded={open}
            aria-controls="phone-menu"
            onClick={() => setOpen((o) => !o)}
          >
            <span className="visually-hidden">{open ? 'Close menu' : 'Open menu'}</span>
            <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden>
              {open ? <path d="M6 6l12 12M18 6 6 18" /> : <path d="M4 7h16M4 12h16M4 17h16" />}
            </svg>
          </button>
        </div>
      </div>

      <nav id="phone-menu" className="phone-menu" aria-label="Main" hidden={!open}>
        <div className="container">
          {NAV.map((n) => (
            <Link key={n.href} href={n.href} aria-current={isHere(n.href) ? 'page' : undefined}>
              {n.label}
            </Link>
          ))}
          <Link href="/disclosure" aria-current={isHere('/disclosure') ? 'page' : undefined}>
            CBSE disclosure
          </Link>
          {ERP_LOGIN_URL && <a href={ERP_LOGIN_URL}>Parent login</a>}
        </div>
      </nav>
    </header>
  );
}
