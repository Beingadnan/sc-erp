import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prepareDatabase } from '@school-erp/db/testing';
import { Browser, startApp } from './support.js';

/** A single-school install (SCHOOL_SLUG set) registers only its own school, once. */
describe('Single-school install (e2e)', () => {
  let app: INestApplication;
  const slug = `only-${String(Date.now()).slice(-8)}`;
  const body = (s: string, email: string) => ({
    schoolName: 'Only Public School',
    slug: s,
    campusName: 'Main Campus',
    board: 'CBSE',
    fullName: 'Owner Only',
    email,
    password: 'a long school passphrase 1',
  });

  beforeAll(async () => {
    const pool = await prepareDatabase();
    await pool.end();
    app = await startApp({ SCHOOL_SLUG: slug });
  }, 120_000);

  afterAll(async () => {
    await app?.close();
  });

  it('refuses any other school address', async () => {
    const r = await new Browser(app).post(
      '/auth/register-school',
      body(`other-${slug}`, `x-${slug}@example.test`),
    );
    expect(r.status).toBe(403);
  });

  it('registers its own school once', async () => {
    const ok = await new Browser(app).post(
      '/auth/register-school',
      body(slug, `o-${slug}@example.test`),
    );
    expect(ok.status, JSON.stringify(ok.body)).toBe(201);
    const again = await new Browser(app).post(
      '/auth/register-school',
      body(slug, `p-${slug}@example.test`),
    );
    expect(again.status).toBe(409);
  });
});
