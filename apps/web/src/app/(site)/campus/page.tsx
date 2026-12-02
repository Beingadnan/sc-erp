import type { Metadata } from 'next';
import Link from 'next/link';
import { CampusTour, type Place } from '@/site/components/campus-tour';
import { PHOTOS, SCHOOL } from '@/site/content';

export const metadata: Metadata = {
  title: 'Campus and facilities',
  description: `Walk through the campus of ${SCHOOL.name} on Block Road, Chedra: the assembly ground, the school building, the library and the computer and science laboratories.`,
  alternates: { canonical: '/campus' },
};

// Figures are the school's own, from its CBSE mandatory disclosure.
const PLACES: Place[] = [
  {
    id: 'ground',
    name: 'Assembly ground',
    figure: { value: '12,342', unit: ' m²', label: 'campus area' },
    text: 'Every school day starts here with the morning assembly. The ground has play equipment for games.',
    photo: PHOTOS.assembly,
  },
  {
    id: 'building',
    name: 'School building',
    figure: { value: '25', label: 'classrooms' },
    text: 'The two-storey school building, home to every class from LKG to Class X.',
    photo: PHOTOS.building,
  },
  {
    id: 'library',
    name: 'Library',
    text: 'Shelves of books and long tables for quiet reading.',
    photo: PHOTOS.library,
  },
  {
    id: 'computers',
    name: 'Computer lab',
    figure: { value: '3', label: 'laboratories, with computers' },
    text: 'Computers with internet for hands-on lessons.',
    photo: PHOTOS.computerLab,
  },
  {
    id: 'science',
    name: 'Science lab',
    text: 'Models, specimens and benches for practical work.',
    photo: PHOTOS.scienceLab,
  },
  {
    id: 'gate',
    name: 'School gate',
    text: 'The entrance on Block Road, Chedra, Bishnugarh.',
    photo: PHOTOS.gate,
  },
];

const NUMBERS = [
  { value: '12,342', unit: 'm²', label: 'Campus area' },
  { value: '25', label: 'Classrooms' },
  { value: '3', label: 'Laboratories, including computers' },
  { value: '9 + 12', label: 'Toilets for girls and for boys' },
];

export default function Campus() {
  return (
    <>
      <CampusTour
        places={PLACES}
        facts={[
          ['Classrooms', '25'],
          ['Laboratories', '3'],
          ['Internet', 'Yes'],
        ]}
      />

      <section className="band container" aria-labelledby="num-h">
        <div className="sec-top">
          <h2 id="num-h" className="sec-h">
            The campus in numbers.
          </h2>
          <p className="sec-note">From the school’s CBSE mandatory disclosure.</p>
        </div>
        <dl className="big-numbers">
          {NUMBERS.map((n) => (
            <div key={n.label}>
              <dt>{n.label}</dt>
              <dd className="num">
                {n.value}
                {n.unit && <small> {n.unit}</small>}
              </dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="band band-navy" aria-labelledby="see-h">
        <div className="container see">
          <div>
            <h2 id="see-h" className="sec-h">
              See it for yourself.
            </h2>
            <p className="see-p">
              {SCHOOL.address}. The office is open {SCHOOL.hours.replace('Monday', 'from Monday')}.
            </p>
          </div>
          <div className="see-actions">
            <a
              className="btn btn-accent btn-lg"
              href={SCHOOL.mapUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              Get directions
            </a>
            <Link className="btn btn-on-dark btn-lg" href="/admissions#enquire">
              Admission enquiry
            </Link>
          </div>
        </div>
      </section>
    </>
  );
}
