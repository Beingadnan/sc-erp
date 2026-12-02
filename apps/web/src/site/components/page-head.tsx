import type { ReactNode } from 'react';
import { Pic } from '@/site/components/pic';
import type { Photo } from '@/site/content';

/** Opening of an inner page: the title, one line, and a wide photo when the page has one. */
export function PageHead({
  title,
  children,
  photo,
}: {
  title: string;
  children: ReactNode;
  photo?: Photo;
}) {
  return (
    <header className={`page-head container${photo ? ' with-photo' : ''}`}>
      <div>
        <h1 className="page-h">{title}</h1>
        <p className="page-lead">{children}</p>
      </div>
      {photo && (
        <Pic photo={photo} sizes="(max-width: 48rem) 92vw, 55vw" eager className="page-photo" />
      )}
    </header>
  );
}
