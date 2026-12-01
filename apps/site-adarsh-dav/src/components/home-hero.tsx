import { Pic } from '@/components/pic';
import { ADMISSION_CLASSES, PEOPLE, PHOTOS, SCHOOL } from '@/content';

const tel = (p: string) => `tel:${p.replace(/\s/g, '')}`;

/** LKG to X, in order; the last one is not open for new admissions. */
const LADDER = ['LKG', 'UKG', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];

/**
 * Home hero (after MotionSites "Mindora"): a washed-out photo of the school behind a centred
 * motto, one line and the class picker, then three tall photo cards carrying the school's
 * own figures. No script: the class picker is a plain GET form.
 */
export function HomeHero() {
  return (
    <section className="mh" aria-labelledby="hero-h">
      <div className="mh-bg" aria-hidden>
        <img src={`${PHOTOS.assembly.src}-800.webp`} alt="" width={800} height={387} />
      </div>

      <div className="container mh-inner">
        <h1 id="hero-h" className="mh-h">
          Love, Truth &amp; Joy,
          <br />
          from LKG to Class&nbsp;X.
        </h1>
        <p className="mh-p">A CBSE school in Chedra, Bishnugarh, Hazaribag.</p>

        <form className="pick mh-pick" action="/admissions" method="get">
          <label htmlFor="pick-class" className="visually-hidden">
            Class you are looking for
          </label>
          <select id="pick-class" name="class" defaultValue="">
            <option value="" disabled>
              Choose a class
            </option>
            {ADMISSION_CLASSES.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
          <button type="submit" className="btn btn-ink">
            Enquire
          </button>
        </form>
        <a className="mh-call" href={tel(SCHOOL.phones[0]!)}>
          Or call the office on {SCHOOL.phones[0]}
        </a>

        <ul className="mh-cards">
          <li className="mh-card">
            <Pic photo={PHOTOS.building} sizes="(max-width: 48rem) 88vw, 30vw" eager />
            <div className="mh-glass">
              <h2 className="mh-card-h">Our campus</h2>
              <p className="mh-fig num">
                12,342<small> m²</small>
              </p>
              <p className="mh-note">
                {SCHOOL.address.split(',').slice(0, 2).join(',')}, with 25 classrooms and 3
                laboratories.
              </p>
            </div>
          </li>

          <li className="mh-card">
            <Pic photo={PHOTOS.staff} sizes="(max-width: 48rem) 88vw, 30vw" eager />
            <div className="mh-glass">
              <h2 className="mh-card-h">Our teachers</h2>
              <div className="mh-chip">
                <p className="mh-fig num">{PEOPLE.staff.total}</p>
                <dl className="mh-split">
                  <div>
                    <dt>Graduate teachers</dt>
                    <dd className="num">{PEOPLE.staff.tgt}</dd>
                  </div>
                  <div>
                    <dt>Primary teachers</dt>
                    <dd className="num">{PEOPLE.staff.prt}</dd>
                  </div>
                </dl>
              </div>
              <p className="mh-note">With a special educator and a counsellor.</p>
            </div>
          </li>

          <li className="mh-card">
            <Pic photo={PHOTOS.assembly} sizes="(max-width: 48rem) 88vw, 30vw" eager />
            <div className="mh-glass">
              <h2 className="mh-card-h">Our classes</h2>
              <ol className="mh-ladder" aria-label="Classes LKG to X">
                {LADDER.map((c, n) => (
                  <li
                    key={c}
                    data-open={n < LADDER.length - 1 || undefined}
                    data-label={['LKG', 'I', 'V', 'X'].includes(c) || undefined}
                  >
                    <span>{c}</span>
                  </li>
                ))}
              </ol>
              <p className="mh-note">
                CBSE affiliation no. {SCHOOL.affiliationNo}. New admissions up to Class IX.
              </p>
            </div>
          </li>
        </ul>
      </div>
    </section>
  );
}
