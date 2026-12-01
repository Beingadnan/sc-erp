import { describe, expect, it } from 'vitest';
import {
  composeMessageSchema,
  maskAddress,
  messageTemplateSchema,
  renderMessage,
  smsNumber,
} from './messaging.js';

describe('messaging helpers', () => {
  it('fills known placeholders and leaves unknown ones visible', () => {
    expect(
      renderMessage('Dear {name}, {student_name} was absent on {date}. {oops}', {
        name: 'Sunil',
        student_name: 'Ira',
        date: '1 Dec',
      }),
    ).toBe('Dear Sunil, Ira was absent on 1 Dec. {oops}');
    // Values are not re-scanned for placeholders.
    expect(renderMessage('{name}', { name: '{student_name}', student_name: 'x' })).toBe(
      '{student_name}',
    );
  });

  it('accepts only Indian mobile numbers for SMS', () => {
    expect(smsNumber('+91 98765 43210')).toBe('919876543210');
    expect(smsNumber('9876543210')).toBe('919876543210');
    expect(smsNumber('919876543210')).toBe('919876543210');
    expect(smsNumber('5876543210')).toBeNull();
    expect(smsNumber('12345')).toBeNull();
    expect(smsNumber(null)).toBeNull();
  });

  it('masks addresses for logs and screens', () => {
    expect(maskAddress('919876543210')).toBe('••••••3210');
    expect(maskAddress('asha@school.in')).toBe('a•••@school.in');
  });

  it('validates compose input', () => {
    const base = {
      campusId: '01a1dd66-0000-7000-8000-000000000001',
      title: 'PTM',
      body: 'Hello {name}',
      audience: { kind: 'staff' },
    };
    expect(composeMessageSchema.safeParse({ ...base, channels: [] }).success).toBe(false);
    expect(composeMessageSchema.safeParse({ ...base, channels: ['sms', 'sms'] }).success).toBe(
      false,
    );
    expect(composeMessageSchema.safeParse({ ...base, channels: ['fax'] }).success).toBe(false);
    const ok = composeMessageSchema.parse({ ...base, channels: ['in_app', 'sms'] });
    expect(ok.templateId).toBeNull();
    expect(
      composeMessageSchema.safeParse({
        ...base,
        channels: ['sms'],
        audience: { kind: 'students', studentIds: [] },
      }).success,
    ).toBe(false);
  });

  it('checks provider template ids', () => {
    expect(
      messageTemplateSchema.safeParse({ name: 'Absent', body: 'x', smsTemplateId: 'abc;drop' })
        .success,
    ).toBe(false);
    expect(
      messageTemplateSchema.parse({ name: 'Absent', body: 'x', smsTemplateId: '64f1a2b3c4' })
        .smsTemplateId,
    ).toBe('64f1a2b3c4');
  });
});
