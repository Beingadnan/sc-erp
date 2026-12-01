'use client';

import { useState } from 'react';
import { SCHOOL } from '@/content';

const CLASSES = [
  'LKG',
  'UKG',
  'Class I',
  'Class II',
  'Class III',
  'Class IV',
  'Class V',
  'Class VI',
  'Class VII',
  'Class VIII',
  'Class IX',
];

/**
 * Admission enquiry. Posts to the school's ERP (public endpoint, same origin through this site's
 * proxy), where it appears under Admissions → Inquiries for the office to call back.
 */
export function EnquiryForm() {
  const [state, setState] = useState<'idle' | 'sending' | 'done'>('idle');
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});

  const submit = async (form: HTMLFormElement) => {
    const d = new FormData(form);
    const body = {
      parentName: String(d.get('parentName') ?? ''),
      phone: String(d.get('phone') ?? ''),
      email: String(d.get('email') ?? ''),
      studentName: String(d.get('studentName') ?? ''),
      classSought: String(d.get('classSought') ?? ''),
      message: String(d.get('message') ?? ''),
      consent: d.get('consent') === 'on',
      website: String(d.get('website') ?? ''),
    };
    setState('sending');
    setError(null);
    setFields({});
    try {
      const res = await fetch(
        `/api/v1/public/schools/${encodeURIComponent(SCHOOL.erpSlug)}/inquiries`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
        },
      );
      if (res.ok) {
        setState('done');
        form.reset();
        return;
      }
      const json = (await res.json().catch(() => ({}))) as {
        error?: { message?: string; details?: { fields?: Record<string, string> } };
      };
      setFields(json.error?.details?.fields ?? {});
      setError(
        res.status === 429
          ? 'Too many enquiries from this connection. Please call the office instead.'
          : res.status === 404 || res.status >= 500
            ? `Online enquiries are not available right now. Please call the office on ${SCHOOL.phones[0]}.`
            : (json.error?.message ?? 'Could not send. Please call the office.'),
      );
    } catch {
      setError('Could not reach the school. Please call the office.');
    }
    setState('idle');
  };

  if (state === 'done') {
    return (
      <div className="form-done" role="status">
        <p className="big">Thank you.</p>
        <p>The school office will call you back. You can also call {SCHOOL.phones[0]}.</p>
        <button type="button" className="pill" onClick={() => setState('idle')}>
          Send another enquiry
        </button>
      </div>
    );
  }

  return (
    <form
      className="form"
      onSubmit={(e) => {
        e.preventDefault();
        void submit(e.currentTarget);
      }}
    >
      <label>
        <span>Parent’s name</span>
        <input name="parentName" required minLength={2} maxLength={100} autoComplete="name" />
        {fields.parentName && <em>{fields.parentName}</em>}
      </label>
      <label>
        <span>Mobile number</span>
        <input
          name="phone"
          required
          inputMode="tel"
          autoComplete="tel"
          placeholder="10-digit mobile"
        />
        {fields.phone && <em>{fields.phone}</em>}
      </label>
      <label>
        <span>Child’s name</span>
        <input name="studentName" maxLength={100} />
      </label>
      <label>
        <span>Class</span>
        <select name="classSought" defaultValue="">
          <option value="">Choose…</option>
          {CLASSES.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
      </label>
      <label className="wide">
        <span>Email (optional)</span>
        <input name="email" type="email" autoComplete="email" />
        {fields.email && <em>{fields.email}</em>}
      </label>
      <label className="wide">
        <span>Message (optional)</span>
        <textarea name="message" rows={3} maxLength={2000} />
      </label>
      {/* Spam trap: people never see or fill this. */}
      <input className="hp" name="website" tabIndex={-1} autoComplete="off" aria-hidden />
      <label className="check wide">
        <input type="checkbox" name="consent" required />
        <span>The school may contact me by phone, SMS, WhatsApp or email about admission.</span>
      </label>
      {error && (
        <p className="form-error wide" role="alert">
          {error}
        </p>
      )}
      <button type="submit" className="cta wide" disabled={state === 'sending'}>
        {state === 'sending' ? 'Sending…' : 'Send enquiry'}
        <svg viewBox="0 0 24 24" aria-hidden>
          <path d="M5 12h14M13 6l6 6-6 6" />
        </svg>
      </button>
    </form>
  );
}
