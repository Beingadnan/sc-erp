'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent as ReactKeyboardEvent } from 'react';
import { CATEGORIES, CHAPTERS, SCHOOL } from '@/content';
import type { Category, Chapter } from '@/content';

/* ------------------------------------------------------------------------------------------------
 * The hero: twelve CSS-3D hardcover "chapters" of the school orbiting the headline on a rounded
 * ring. Spring physics for every property, one requestAnimationFrame loop, no libraries.
 * Drag to throw, scroll or drag the background to spin, click to open, search and filter, grid.
 * ---------------------------------------------------------------------------------------------- */

type Key = 'x' | 'y' | 'z' | 'rx' | 'ry' | 'rz' | 's' | 'o' | 'open';
const KEYS: Key[] = ['x', 'y', 'z', 'rx', 'ry', 'rz', 's', 'o', 'open'];
const K: Record<Key, number> = {
  x: 120,
  y: 120,
  z: 140,
  rx: 160,
  ry: 160,
  rz: 120,
  s: 170,
  o: 90,
  open: 110,
};
const C: Record<Key, number> = {
  x: 17,
  y: 17,
  z: 20,
  rx: 18,
  ry: 18,
  rz: 15,
  s: 21,
  o: 19,
  open: 20,
};
const TILTS = [-16, 12, -8, 15, -13, 9, -18, 11, -6, 17, -12, 7];
const THROW_LINES = ['Nice throw.', 'It always comes back.', 'Gravity: optional.'];

type State = Record<Key, number>;
interface Body {
  p: State;
  v: State;
  t: State;
  seed: number;
  tilt: number;
  release: number;
}
const zero = (): State => ({ x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0, s: 0.15, o: 0, open: 0 });

const norm = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();

/** A rounded-rectangle ring (superellipse, exponent .5), sampled and parameterised by arc length. */
function makeRing(cx: number, cy: number, rx: number, ry: number) {
  const N = 720;
  const pts: Array<[number, number]> = [];
  for (let i = 0; i < N; i += 1) {
    const a = (i / N) * Math.PI * 2;
    const c = Math.cos(a);
    const s = Math.sin(a);
    pts.push([
      cx + rx * Math.sign(c) * Math.abs(c) ** 0.5,
      cy + ry * Math.sign(s) * Math.abs(s) ** 0.5,
    ]);
  }
  const len = [0];
  for (let i = 1; i <= N; i += 1) {
    const [x0, y0] = pts[i - 1]!;
    const [x1, y1] = pts[i % N]!;
    len.push(len[i - 1]! + Math.hypot(x1 - x0, y1 - y0));
  }
  const total = len[N]!;
  return (u: number): [number, number] => {
    const d = (((u % 1) + 1) % 1) * total;
    let lo = 0;
    let hi = N;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (len[mid]! <= d) lo = mid;
      else hi = mid;
    }
    const f = (d - len[lo]!) / (len[lo + 1]! - len[lo]! || 1);
    const [x0, y0] = pts[lo]!;
    const [x1, y1] = pts[(lo + 1) % N]!;
    return [x0 + (x1 - x0) * f, y0 + (y1 - y0) * f];
  };
}

function Cover({ c, small }: { c: Chapter; small?: boolean }) {
  const style = {
    '--bg': c.cover.bg,
    '--ink': c.cover.ink,
  } as CSSProperties;
  return (
    <div
      className={`cv${c.cover.pattern ? ' cv-check' : ''}${c.cover.photo ? ' cv-photo' : ''}`}
      style={style}
    >
      {c.cover.photo && (
        <img
          src={c.cover.photo}
          alt=""
          draggable={false}
          referrerPolicy="no-referrer"
          loading="lazy"
        />
      )}
      {!small && (
        <div className="cv-text">
          <span className="cv-kicker">{c.cat}</span>
          <span className="cv-mark">{c.mark}</span>
          <span className="cv-by">{c.by}</span>
        </div>
      )}
      <span className="cv-crease" />
      <span className="cv-sheen" />
    </div>
  );
}

function Book3D({
  c,
  refFn,
  i,
  label,
}: {
  c: Chapter;
  i: number;
  refFn: (el: HTMLElement | null) => void;
  label: string;
}) {
  return (
    <div
      className="book"
      ref={refFn}
      data-i={i}
      role="button"
      tabIndex={0}
      aria-label={label}
      style={{ '--spine': c.cover.spine, '--end': c.cover.end } as CSSProperties}
    >
      <div className="b3d">
        <div className="face front">
          <Cover c={c} />
          <div className="inside" />
        </div>
        <div className="face page1">
          <span className="p-cat">{c.cat}</span>
          <span className="p-title">{c.title}</span>
          <span className="p-note">{c.note}</span>
          <span className="p-by">{c.by}</span>
        </div>
        <div className="face back" />
        <div className="face spine" />
        <div className="face fore" />
        <div className="face top" />
        <div className="face bottom" />
      </div>
    </div>
  );
}

export function BookOrbit() {
  const hero = useRef<HTMLElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const bookEls = useRef<Array<HTMLElement | null>>([]);
  const shadowEls = useRef<Array<HTMLElement | null>>([]);
  const tip = useRef<HTMLDivElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);

  const [mode, setMode] = useState<'orbit' | 'grid'>('orbit');
  const [focus, setFocus] = useState<number | null>(null);
  const [opened, setOpened] = useState(true);
  const [query, setQuery] = useState('');
  const [chip, setChip] = useState<Category | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [sel, setSel] = useState(0);
  const [toast, setToast] = useState<string | null>(null);
  const [mini, setMini] = useState(0);
  const [mobile, setMobile] = useState(false);

  const active = useMemo(() => {
    const q = norm(query.trim());
    return CHAPTERS.map(
      (c) =>
        (!chip || c.cat === chip) &&
        (!q || norm(`${c.title} ${c.by} ${c.cat} ${c.note}`).includes(q)),
    );
  }, [query, chip]);
  const results = useMemo(
    () => (query.trim() ? CHAPTERS.map((c, i) => ({ c, i })).filter((x) => active[x.i]) : []),
    [query, active],
  );

  // Everything the animation loop reads, kept current without restarting the loop.
  const live = useRef({
    mode,
    focus,
    opened,
    active,
    hover: -1,
    drag: null as null | {
      i: number;
      px: number;
      py: number;
      vx: number;
      vy: number;
      moved: number;
      t: number;
    },
    spin: null as null | { x: number; last: number },
    mx: 0.5,
    my: 0.5,
    px: -9999,
    py: -9999,
    phase: 0,
    phaseV: 0,
    start: 0,
    reduced: false,
    visible: true,
  });
  live.current.mode = mode;
  live.current.focus = focus;
  live.current.opened = opened;
  live.current.active = active;

  const bodies = useRef<Body[]>(
    CHAPTERS.map((_, i) => ({
      p: zero(),
      v: { ...zero(), s: 0 },
      t: zero(),
      seed: Math.sin(i * 91.7) * 0.5 + 0.5,
      tilt: TILTS[i]!,
      release: 0.25 + i * 0.07,
    })),
  );

  const say = useCallback((text: string) => {
    setToast(text);
    window.clearTimeout((say as unknown as { t?: number }).t);
    (say as unknown as { t?: number }).t = window.setTimeout(() => setToast(null), 1800);
  }, []);

  const kickAll = (energy = 1) => {
    for (const b of bodies.current) {
      b.v.rz += (Math.random() - 0.5) * 260 * energy;
      b.v.z += 220 * energy;
    }
  };

  const open = useCallback((i: number) => {
    setFocus(i);
    setOpened(false);
    setSearchOpen(false);
    window.setTimeout(() => setOpened(true), 650);
  }, []);
  const close = useCallback(() => setFocus(null), []);

  /* ------------------------------------------- the loop ------------------------------------------- */
  useEffect(() => {
    const L = live.current;
    L.reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    L.start = performance.now();
    let raf = 0;
    let last = performance.now();
    let W = 1;
    let H = 1;
    let BW = 150;
    let BH = 200;
    let ring = makeRing(0, 0, 1, 1);
    let small = false;

    const measure = () => {
      const r = hero.current!.getBoundingClientRect();
      W = r.width;
      H = r.height;
      small = W < 760;
      setMobile(small);
      BW = small ? Math.min(W * 0.3, 140) : Math.min(230, Math.max(130, W * 0.128));
      BH = BW * 1.327;
      const D = BW * 0.085;
      stage.current!.style.setProperty('--bw', `${BW}px`);
      stage.current!.style.setProperty('--bh', `${BH}px`);
      stage.current!.style.setProperty('--d', `${D}px`);
      ring = small
        ? makeRing(W / 2, H * 0.53, W * 0.5, H * 0.42)
        : makeRing(W / 2, H * 0.53, W * 0.42, H * 0.43);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(hero.current!);
    const io = new IntersectionObserver(([e]) => {
      L.visible = Boolean(e?.isIntersecting);
    });
    io.observe(hero.current!);

    const targets = (now: number) => {
      const t = (now - L.start) / 1000;
      const list = bodies.current;
      const on = list.map((_, i) => L.active[i]);
      const order = list.map((_, i) => i).filter((i) => on[i]);
      const n = Math.max(1, order.length);
      const cols = small ? 3 : 6;
      const gs = Math.min(0.78, (0.24 * H) / BH);
      const rows = Math.ceil(order.length / cols);
      list.forEach((b, i) => {
        const T = b.t;
        const depth = 0.6 + b.seed * 0.8;
        const par = { x: (L.mx - 0.5) * -38 * depth, y: (L.my - 0.5) * -26 * depth };
        T.rx = (L.my - 0.5) * -16;
        T.ry = (L.mx - 0.5) * 22;
        T.open = 0;
        T.o = 1;
        if (t < b.release && !L.reduced) {
          Object.assign(T, { x: W / 2, y: H * 0.5, z: 0, rz: 0, s: 0.15, o: 0 });
          return;
        }
        if (L.focus !== null) {
          if (i === L.focus) {
            const s = Math.min(1.6, (0.56 * H) / BH);
            const fx = small
              ? W / 2 + (BW * Math.min(1.2, (0.4 * H) / BH)) / 2
              : Math.max(BW * s * 1.5 + 30, 0.53 * W - (BW * s) / 2 - 24);
            Object.assign(T, {
              x: fx + par.x * 0.2,
              y: (small ? 0.3 : 0.5) * H + par.y * 0.2,
              z: 120,
              rz: 0,
              ry: -12 + T.ry * 0.3,
              rx: T.rx * 0.3,
              s: small ? Math.min(1.2, (0.4 * H) / BH) : s,
              open: L.opened ? 0.92 : 0,
            });
          } else {
            const a = Math.atan2(b.p.y - H / 2, b.p.x - W / 2);
            Object.assign(T, {
              x: W / 2 + Math.cos(a) * W * 0.62,
              y: H / 2 + Math.sin(a) * H * 0.62,
              z: -80,
              s: 0.8,
              o: 0,
              rz: b.tilt,
            });
          }
          return;
        }
        if (!on[i]) {
          Object.assign(T, { x: b.p.x, y: H + 1.2 * BH, z: 0, rz: b.tilt * 4, s: 0.9, o: 0 });
          return;
        }
        const k = order.indexOf(i);
        const bob = L.reduced ? 0 : Math.sin(t * 0.7 + i * 1.7) * 5;
        if (L.mode === 'grid') {
          const c = k % cols;
          const r = Math.floor(k / cols);
          const inRow = r === rows - 1 ? order.length - r * cols : cols;
          const gap = BW * gs * 1.18;
          Object.assign(T, {
            x: W / 2 + (c - (inRow - 1) / 2) * gap + par.x * 0.3,
            y: H * 0.66 + (r - (rows - 1) / 2) * BH * gs * 1.12 + par.y * 0.3,
            z: 0,
            rz: b.tilt * 0.15,
            s: gs,
          });
        } else {
          const [x, y] = ring(L.phase / (Math.PI * 2) + k / n);
          let lift = 0;
          let shrink = 1;
          if (Math.abs(x - W / 2) < 0.2 * W && y < H * 0.53) {
            const f = 1 - Math.abs(x - W / 2) / (0.2 * W);
            lift = f * (0.17 * H + 0.35 * BH) * (small ? 0.4 : 1);
            shrink = 1 - 0.25 * f;
          }
          Object.assign(T, {
            x: x + par.x,
            y: y - lift + par.y + bob,
            z: 0,
            rz: b.tilt + (L.reduced ? 0 : Math.sin(t * 0.5 + i) * 2),
            s: shrink,
          });
        }
        // Cursor repel.
        const dx = T.x - L.px;
        const dy = T.y - L.py;
        const dist = Math.hypot(dx, dy);
        const R = 1.25 * BW;
        if (dist < R && dist > 0.01 && L.drag?.i !== i) {
          const push = ((R - dist) / R) * 0.35 * BW;
          T.x += (dx / dist) * push;
          T.y += (dy / dist) * push;
        }
        if (L.hover === i) {
          T.z = 70;
          T.s *= 1.07;
          T.rz *= 0.45;
          T.open = 0.06;
        }
      });
    };

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.033, (now - last) / 1000);
      last = now;
      if (!L.visible) return;
      if (L.focus === null && L.mode === 'orbit' && !L.spin) {
        L.phase += (L.reduced ? 0 : 0.035) * dt + L.phaseV;
        L.phaseV *= 0.93;
      }
      targets(now);
      const h = dt / 4;
      bodies.current.forEach((b, i) => {
        if (L.drag?.i === i) {
          b.p.x = L.drag.px;
          b.p.y = L.drag.py;
          b.p.z = 110;
          b.p.s = 1.1;
          b.p.rz = b.tilt + L.drag.vx * 2.2;
          b.p.ry = L.drag.vx * 3;
          b.p.rx = -L.drag.vy * 3;
          b.p.o = 1;
          for (const k of KEYS) b.v[k] = 0;
        } else {
          for (let s = 0; s < 4; s += 1) {
            for (const k of KEYS) {
              const a = K[k] * (b.t[k] - b.p[k]) - C[k] * b.v[k];
              b.v[k] += a * h;
              b.p[k] += b.v[k] * h;
            }
          }
        }
        const el = bookEls.current[i];
        const sh = shadowEls.current[i];
        if (!el || !sh) return;
        const p = b.p;
        el.style.transform = `translate3d(${p.x - BW / 2}px, ${p.y - BH / 2}px, ${p.z}px) rotateZ(${p.rz}deg) rotateX(${p.rx}deg) rotateY(${p.ry}deg) scale(${p.s})`;
        el.style.opacity = String(Math.max(0, Math.min(1, p.o)));
        el.style.zIndex = String(Math.round(1000 + p.z));
        el.style.setProperty('--open', String(Math.max(0, Math.min(1, p.open))));
        el.style.setProperty('--gx', `${(p.ry / 22) * 60}%`);
        el.style.pointerEvents = p.o < 0.3 ? 'none' : 'auto';
        const lift = Math.max(0, p.z);
        sh.style.transform = `translate3d(${p.x - BW / 2 + lift * 0.25}px, ${p.y + (BH * p.s) / 2 - 10 + lift * 0.35}px, 0) scale(${p.s * (1 - Math.min(0.4, lift / 400))}, ${p.s * 0.22})`;
        // Books lifted over the logo and search keep no floor shadow there.
        const high = Math.max(0, Math.min(1, (p.y - 0.12 * H) / (0.18 * H)));
        sh.style.opacity = String(
          Math.max(0, Math.min(1, p.o)) * (1 - Math.min(0.7, lift / 260)) * 0.9 * high,
        );
      });
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
    };
  }, []);

  /* ------------------------------------------ input ------------------------------------------ */
  useEffect(() => {
    const L = live.current;
    const el = hero.current!;
    const onMove = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      L.mx = (e.clientX - r.left) / r.width;
      L.my = (e.clientY - r.top) / r.height;
      L.px = e.clientX - r.left;
      L.py = e.clientY - r.top;
      if (L.drag) {
        const now = performance.now();
        const dtm = Math.max(1, now - L.drag.t);
        const nx = L.px;
        const ny = L.py;
        L.drag.vx = ((nx - L.drag.px) / dtm) * 16;
        L.drag.vy = ((ny - L.drag.py) / dtm) * 16;
        L.drag.moved += Math.hypot(nx - L.drag.px, ny - L.drag.py);
        L.drag.px = nx;
        L.drag.py = ny;
        L.drag.t = now;
      }
      if (L.spin) {
        L.phaseV = ((e.clientX - L.spin.x) / r.width) * 0.25;
        L.phase += L.phaseV;
        L.spin.x = e.clientX;
      }
      if (tip.current) {
        tip.current.style.transform = `translate(${L.px + 16}px, ${L.py + 18}px)`;
      }
    };
    const onLeave = () => {
      L.px = -9999;
      L.py = -9999;
    };
    const onUp = () => {
      if (L.drag) {
        const d = L.drag;
        const b = bodies.current[d.i]!;
        L.drag = null;
        if (d.moved < 6) {
          open(d.i);
        } else {
          b.v.x = d.vx * 60;
          b.v.y = d.vy * 60;
          b.v.rz = d.vx * 30;
          say(THROW_LINES[Math.floor(Math.random() * THROW_LINES.length)]!);
        }
      }
      L.spin = null;
    };
    const onWheel = (e: WheelEvent) => {
      if (L.focus === null && L.mode === 'orbit') L.phaseV += e.deltaY * 0.00009;
    };
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerleave', onLeave);
    window.addEventListener('pointerup', onUp);
    el.addEventListener('wheel', onWheel, { passive: true });
    // An interrupted gesture (second finger, scroll take-over, window switch) just lets go.
    const onCancel = () => {
      L.drag = null;
      L.spin = null;
    };
    window.addEventListener('pointercancel', onCancel);
    window.addEventListener('blur', onCancel);
    return () => {
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerleave', onLeave);
      window.removeEventListener('pointerup', onUp);
      el.removeEventListener('wheel', onWheel);
      window.removeEventListener('pointercancel', onCancel);
      window.removeEventListener('blur', onCancel);
    };
  }, [open, say]);

  // Keyboard: "/" focuses search; in focus view ← → move and Esc closes.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing =
        (e.target as HTMLElement)?.tagName === 'INPUT' ||
        (e.target as HTMLElement)?.tagName === 'TEXTAREA';
      if (e.key === '/' && !typing) {
        const r = hero.current?.getBoundingClientRect();
        if (r && r.bottom > 0) {
          e.preventDefault();
          searchInput.current?.focus();
        }
      }
      if (live.current.focus === null) return;
      if (e.key === 'Escape') close();
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        const list = CHAPTERS.map((_, i) => i).filter((i) => live.current.active[i]);
        const at = list.indexOf(live.current.focus);
        const next = list[(at + (e.key === 'ArrowRight' ? 1 : -1) + list.length) % list.length];
        if (next !== undefined) open(next);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, close]);

  // The mini book in the headline turns to the next cover every 2.6 s.
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const t = window.setInterval(() => setMini((m) => (m + 1) % CHAPTERS.length), 2600);
    return () => window.clearInterval(t);
  }, []);

  // The chapter view takes keyboard focus while open and gives it back to the book on close.
  const closeBtn = useRef<HTMLButtonElement>(null);
  const lastFocus = useRef<number | null>(null);
  useEffect(() => {
    document.body.classList.toggle('focus', focus !== null);
    if (focus !== null) {
      lastFocus.current = focus;
      closeBtn.current?.focus({ preventScroll: true });
    } else if (lastFocus.current !== null) {
      bookEls.current[lastFocus.current]?.focus({ preventScroll: true });
      lastFocus.current = null;
    }
  }, [focus]);

  const bookDown = (i: number) => (e: React.PointerEvent) => {
    if (live.current.focus !== null) return;
    e.stopPropagation();
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
    const r = hero.current!.getBoundingClientRect();
    live.current.drag = {
      i,
      px: e.clientX - r.left,
      py: e.clientY - r.top,
      vx: 0,
      vy: 0,
      moved: 0,
      t: performance.now(),
    };
  };

  const toggleMode = (m?: 'orbit' | 'grid') => {
    const next = m ?? (mode === 'orbit' ? 'grid' : 'orbit');
    if (next === mode) return;
    setFocus(null);
    setMode(next);
    kickAll();
  };

  const shuffle = () => {
    for (const b of bodies.current) {
      b.tilt = (Math.random() - 0.5) * 36;
      b.v.rz += (Math.random() - 0.5) * 400;
      b.v.y -= 300 + Math.random() * 300;
    }
    live.current.phaseV += 0.04;
    say('Shelf shuffled');
  };

  const onSearchKey = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSel((s) => Math.min(results.length - 1, s + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSel((s) => Math.max(0, s - 1));
    } else if (e.key === 'Enter' && results[sel]) {
      open(results[sel].i);
    } else if (e.key === 'Escape') {
      setQuery('');
      (e.target as HTMLInputElement).blur();
    }
  };

  const highlight = (text: string) => {
    const q = query.trim();
    if (!q) return text;
    const at = norm(text).indexOf(norm(q));
    if (at < 0) return text;
    return (
      <>
        {text.slice(0, at)}
        <mark>{text.slice(at, at + q.length)}</mark>
        {text.slice(at + q.length)}
      </>
    );
  };

  const f = focus === null ? null : CHAPTERS[focus]!;
  const counts = Object.fromEntries(
    CATEGORIES.map((c) => [c, CHAPTERS.filter((x) => x.cat === c).length]),
  );

  return (
    <section
      ref={hero}
      className={`hero ${mode === 'grid' ? 'is-grid' : ''} ${focus !== null ? 'is-focus' : ''}`}
      aria-label="Adarsh D.A.V. Public School"
      onPointerDown={(e) => {
        if (focus !== null) {
          if ((e.target as HTMLElement).closest('.panel, .fx-btn')) return;
          close();
          return;
        }
        if ((e.target as HTMLElement).closest('button, input, a, .search, .book')) return;
        live.current.spin = { x: e.clientX, last: performance.now() };
      }}
    >
      <div className="grain" aria-hidden />

      <header className="topbar">
        <p className="counter">
          {SCHOOL.board} · Affiliation {SCHOOL.affiliationNo}
        </p>
        <a className="wordmark" href="#top" aria-label={SCHOOL.name}>
          <span>Adarsh</span>
          <span>D.A.V.</span>
        </a>
        <div className="search">
          <svg viewBox="0 0 24 24" aria-hidden>
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.5-3.5" />
          </svg>
          <input
            ref={searchInput}
            type="search"
            value={query}
            placeholder="Search the school"
            aria-label="Search the school"
            onChange={(e) => {
              setQuery(e.target.value);
              setSel(0);
              setSearchOpen(true);
            }}
            onFocus={() => setSearchOpen(true)}
            onBlur={() => window.setTimeout(() => setSearchOpen(false), 150)}
            onKeyDown={onSearchKey}
          />
          <kbd>/</kbd>
          {searchOpen && query.trim() && (
            <ul className="results" role="listbox">
              {results.length ? (
                results.map((r, k) => (
                  <li key={r.c.id} role="option" aria-selected={k === sel}>
                    <button
                      type="button"
                      onMouseDown={() => open(r.i)}
                      className={k === sel ? 'sel' : ''}
                    >
                      <span className="thumb" style={{ background: r.c.cover.bg }} />
                      <span>
                        <b>{highlight(r.c.title)}</b>
                        <small>{highlight(r.c.by)}</small>
                      </span>
                    </button>
                  </li>
                ))
              ) : (
                <li className="empty">Nothing matches “{query.trim()}”…</li>
              )}
            </ul>
          )}
        </div>
        <a className="pill pill-dark" href="#admissions">
          Admissions open
        </a>
      </header>

      <div className="copy">
        <h1>
          <span className="mask">
            <span>A School of</span>
          </span>
          <span className="mask">
            <span>
              Love, Truth{' '}
              <button
                type="button"
                className="mini"
                onClick={shuffle}
                aria-label="Shuffle the books"
              >
                <span
                  className="mini-b"
                  key={mini}
                  style={{ background: CHAPTERS[mini]!.cover.bg }}
                >
                  <span style={{ color: CHAPTERS[mini]!.cover.ink }}>
                    {CHAPTERS[mini]!.mark.slice(0, 1)}
                  </span>
                </span>
              </button>{' '}
              &amp; Joy.
            </span>
          </span>
        </h1>
        <p className="sub">
          {SCHOOL.name}, {SCHOOL.place} — CBSE, {SCHOOL.classes}. Value-based education rooted in
          our Vedic heritage.
        </p>
        <button type="button" className="cta" onClick={() => toggleMode()}>
          {mode === 'grid' ? 'Back to orbit' : 'Explore the school'}
          <svg viewBox="0 0 24 24" aria-hidden>
            <path d="M5 12h14M13 6l6 6-6 6" />
          </svg>
        </button>
        <div className="chips" role="group" aria-label="Filter chapters">
          {CATEGORIES.map((c) => (
            <button
              key={c}
              type="button"
              className={chip === c ? 'on' : ''}
              aria-pressed={chip === c}
              onClick={() => setChip((x) => (x === c ? null : c))}
            >
              {c} <span>{counts[c]}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="stage" ref={stage}>
        {CHAPTERS.map((c, i) => (
          <div
            key={`s${c.id}`}
            className="bshadow"
            ref={(el) => void (shadowEls.current[i] = el)}
          />
        ))}
        {CHAPTERS.map((c, i) => (
          <div
            key={c.id}
            onPointerDown={bookDown(i)}
            onPointerEnter={() => (live.current.hover = i)}
            onPointerLeave={() => live.current.hover === i && (live.current.hover = -1)}
            onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), open(i))}
          >
            <Book3D
              c={c}
              i={i}
              label={`Open ${c.title}`}
              refFn={(el) => void (bookEls.current[i] = el)}
            />
          </div>
        ))}
      </div>

      <div className="tip" ref={tip} aria-hidden>
        <HoverTip live={live} />
      </div>

      {!mobile && <p className="hints">Drag to throw · Scroll to spin · Click to open</p>}
      <div className="switch" role="group" aria-label="Layout">
        <button type="button" aria-pressed={mode === 'orbit'} onClick={() => toggleMode('orbit')}>
          Orbit
        </button>
        <button type="button" aria-pressed={mode === 'grid'} onClick={() => toggleMode('grid')}>
          Grid
        </button>
      </div>

      {f && (
        <>
          <button
            ref={closeBtn}
            type="button"
            className="fx-btn fx-close"
            onClick={close}
            aria-label="Close the chapter"
          >
            <svg viewBox="0 0 24 24" aria-hidden>
              <path d="M6 6l12 12M18 6 6 18" />
            </svg>
          </button>
          <div className="panel" role="dialog" aria-modal="false" aria-label={f.title}>
            <p className="pk">
              {f.cat} · {f.by}
            </p>
            <h2>{f.title}</h2>
            <div className="meta">
              {f.meta.map(([k, v]) => (
                <div key={k}>
                  <span>{k}</span>
                  <b>{v}</b>
                </div>
              ))}
            </div>
            {!mobile && <p className="note">{f.note}</p>}
            <div className="actions">
              <a className="pill pill-dark" href={`#${f.section}`} onClick={close}>
                Read the chapter
              </a>
              <button type="button" className="pill" onClick={() => setOpened((o) => !o)}>
                {opened ? 'Close the cover' : 'Open the cover'}
              </button>
            </div>
          </div>
          <div className="fx-nav">
            {(['ArrowLeft', 'ArrowRight'] as const).map((key) => (
              <button
                key={key}
                type="button"
                className="fx-btn"
                aria-label={key === 'ArrowLeft' ? 'Previous chapter' : 'Next chapter'}
                onClick={() => window.dispatchEvent(new KeyboardEvent('keydown', { key }))}
              >
                <svg viewBox="0 0 24 24" aria-hidden>
                  <path
                    d={key === 'ArrowLeft' ? 'M19 12H5M11 6l-6 6 6 6' : 'M5 12h14M13 6l6 6-6 6'}
                  />
                </svg>
              </button>
            ))}
          </div>
        </>
      )}

      {toast && (
        <p className="toast" role="status">
          {toast}
        </p>
      )}
    </section>
  );
}

/** The black pill that follows the cursor over a book. Polls the hover index cheaply. */
function HoverTip({
  live,
}: {
  live: React.RefObject<{ hover: number; focus: number | null; drag: unknown }>;
}) {
  const [i, setI] = useState(-1);
  useEffect(() => {
    const t = window.setInterval(() => {
      const L = live.current;
      const h = L && L.focus === null && !L.drag ? L.hover : -1;
      setI((x) => (x === h ? x : h));
    }, 60);
    return () => window.clearInterval(t);
  }, [live]);
  if (i < 0) return null;
  const c = CHAPTERS[i]!;
  return (
    <span className="tip-pill">
      <b>{c.title}</b> {c.by}
    </span>
  );
}
