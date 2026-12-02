import Link from 'next/link';
import { ADMISSION_CLASSES, PEOPLE, PHOTOS, SCHOOL, STATS } from '@/site/content';

const classrooms = STATS.find((s) => s.label === 'Classrooms')?.value ?? '25';

function GoIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden>
      <path d="M7 17 17 7M9 7h8v8" />
    </svg>
  );
}

/**
 * Home hero (after MotionSites "Find Your Stay"): a sky band over cream, the motto in three
 * lines on the left with the class picker as a search pill and a facts box, and a fan of three
 * tilted cards on the right that lead to Admissions, Campus and About. No script needed.
 */
export function HomeHero() {
  return (
    <section className="fy" aria-labelledby="hero-h">
      <img
        className="fy-bg"
        src="/photos/campus-arrival-1672.webp"
        srcSet="/photos/campus-arrival-900.webp 900w, /photos/campus-arrival-1672.webp 1672w"
        sizes="100vw"
        width={1672}
        height={941}
        alt=""
        fetchPriority="high"
      />
      <div className="container fy-grid">
        <div className="fy-text">
          <h1 id="hero-h" className="fy-h">
            <span className="fy-l1">A school of</span>
            <span className="fy-l2">Love, Truth &amp; Joy</span>
            <span className="fy-l1">in Bishnugarh.</span>
          </h1>
          <p className="fy-p">CBSE, from LKG to Class X. Admissions open up to Class IX.</p>

          {/* Works without JavaScript: a plain GET to the admissions page with the class chosen. */}
          <form className="fy-pick" action="/admissions" method="get">
            <span className="fy-go" aria-hidden>
              <svg viewBox="0 0 24 24">
                <path d="M3 10 12 5l9 5-9 5-9-5Z" />
                <path d="M7 12v4c0 1 2.2 2.5 5 2.5s5-1.5 5-2.5v-4" />
              </svg>
            </span>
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
            <button type="submit" className="fy-submit">
              Enquire
            </button>
          </form>

          <dl className="fy-stats">
            <div>
              <dt>CBSE affiliation</dt>
              <dd className="num">{SCHOOL.affiliationNo}</dd>
            </div>
            <div>
              <dt>Teachers</dt>
              <dd className="num">{PEOPLE.staff.total}</dd>
            </div>
            <div>
              <dt>Classrooms</dt>
              <dd className="num">{classrooms}</dd>
            </div>
          </dl>
        </div>

        <ul className="fy-fan">
          <li className="fy-card fy-card-1">
            <h2 className="fy-card-h">Admissions open</h2>
            <p>LKG to Class IX</p>
            <p>Forms at the school office</p>
            <Link className="fy-arrow" href="/admissions" aria-label="How to apply">
              <GoIcon />
            </Link>
          </li>
          <li className="fy-card fy-card-2">
            <h2 className="fy-card-h">Our campus</h2>
            <p>12,342 m² on Block Road</p>
            <p>Library and 3 labs</p>
            <Link className="fy-arrow" href="/campus" aria-label="Walk the campus">
              <GoIcon />
            </Link>
            <img
              className="fy-card-img"
              src={`${PHOTOS.assembly.src}-900.webp`}
              alt=""
              width={900}
              height={507}
            />
          </li>
          <li className="fy-card fy-card-3">
            <h2 className="fy-card-h">Our school</h2>
            <p>{SCHOOL.motto}</p>
            <p>Rooted in Vedic heritage</p>
            <Link className="fy-arrow" href="/about" aria-label="About the school">
              <GoIcon />
            </Link>
            <img
              className="fy-card-img"
              src={`${PHOTOS.building.src}-900.webp`}
              alt="The school building on Block Road"
              width={900}
              height={599}
            />
          </li>
        </ul>
      </div>
    </section>
  );
}
