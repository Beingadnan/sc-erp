import type { Metadata } from 'next';
import { PeopleStage, type Person } from '@/site/components/people-stage';
import { Pic } from '@/site/components/pic';
import { MISSION, PEOPLE, PHOTOS, SCHOOL, VISION } from '@/site/content';

export const metadata: Metadata = {
  title: 'About the school',
  description: `${SCHOOL.name}: messages from the Principal and the Secretary, our teachers, and our motto, vision and mission.`,
  alternates: { canonical: '/about' },
};

const [aradhana, anikesh, binod] = PEOPLE.faculty;

// Words are the school's own (its previous site and CBSE disclosure); teachers have no
// message there, so their card says what they teach.
const PEOPLE_ON_STAGE: Person[] = [
  {
    id: 'principal',
    name: PEOPLE.principal.name,
    role: 'Principal',
    detail: PEOPLE.principal.qual,
    words: PEOPLE.principal.message,
    photo: PEOPLE.principal.photo,
    phone: PEOPLE.principal.phone,
  },
  {
    id: 'secretary',
    name: PEOPLE.secretary.name,
    role: 'Secretary',
    detail: '',
    words: PEOPLE.secretary.message,
    photo: PEOPLE.secretary.photo,
    phone: PEOPLE.secretary.phone,
  },
  {
    id: 'aradhana',
    name: aradhana!.name,
    role: 'English teacher, counsellor and wellness teacher',
    detail: aradhana!.qual,
    words: [
      'Teaches English and is the school’s counsellor and wellness teacher, with 5 years of teaching.',
    ],
    photo: aradhana!.photo,
  },
  {
    id: 'anikesh',
    name: anikesh!.name,
    role: 'Teacher',
    detail: anikesh!.qual,
    words: ['Teaches at Adarsh D.A.V. with an M.Sc. and a B.Ed.'],
    photo: anikesh!.photo,
  },
  {
    id: 'binod',
    name: binod!.name,
    role: 'Special educator',
    detail: '',
    words: ['The school’s special educator.'],
    photo: binod!.photo,
  },
];

export default function About() {
  return (
    <>
      <PeopleStage people={PEOPLE_ON_STAGE} />

      <section className="band container believe" aria-labelledby="bel-h">
        <Pic
          photo={PHOTOS.building}
          sizes="(max-width: 62rem) 92vw, 45vw"
          className="believe-photo"
        />
        <div>
          <h2 id="bel-h" className="sec-h">
            {SCHOOL.motto}.
          </h2>
          <p className="believe-lead">
            Value-based education drawn from our Vedic heritage, in step with modern learning.
          </p>
          <dl className="believe-dl">
            <div>
              <dt>Our vision</dt>
              <dd>{VISION}</dd>
            </div>
            <div>
              <dt>Our mission</dt>
              <dd>{MISSION}</dd>
            </div>
          </dl>
        </div>
      </section>

      <section className="band band-soft" aria-labelledby="tc-h">
        <div className="container">
          <div className="sec-top">
            <h2 id="tc-h" className="sec-h">
              {PEOPLE.staff.total} teachers.
            </h2>
          </div>
          <Pic
            photo={PHOTOS.staff}
            sizes="(max-width: 80rem) 92vw, 1200px"
            className="wide-photo"
          />
          <dl className="big-numbers staff-numbers">
            <div>
              <dt>Trained graduate teachers</dt>
              <dd className="num">{PEOPLE.staff.tgt}</dd>
            </div>
            <div>
              <dt>Primary teachers</dt>
              <dd className="num">{PEOPLE.staff.prt}</dd>
            </div>
            <div>
              <dt>Special educator</dt>
              <dd className="num">1</dd>
            </div>
            <div>
              <dt>Counsellor and wellness teacher</dt>
              <dd className="num">1</dd>
            </div>
          </dl>
        </div>
      </section>
    </>
  );
}
