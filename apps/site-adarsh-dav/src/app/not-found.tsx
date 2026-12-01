import Link from 'next/link';

export default function NotFound() {
  return (
    <section className="container lost">
      <h1 className="page-h">This page is not here.</h1>
      <p>It may have moved when the school website was renewed.</p>
      <Link className="btn btn-accent btn-lg" href="/">
        Go to the home page
      </Link>
    </section>
  );
}
