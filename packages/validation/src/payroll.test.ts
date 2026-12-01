import { describe, expect, it } from 'vitest';
import { computePay, salaryStructureSchema } from './payroll.js';

const R = (r: number) => r * 100;
const lines = [
  { key: 'basic', label: 'Basic pay', kind: 'earning' as const, amount: R(20000) },
  { key: 'da', label: 'Dearness allowance', kind: 'earning' as const, amount: R(5000) },
  { key: 'hra', label: 'House rent allowance', kind: 'earning' as const, amount: R(5000) },
  { key: 'tds', label: 'Income tax (TDS)', kind: 'deduction' as const, amount: R(1000) },
];
const rules = {
  pfEnabled: true,
  pfEmployeeBp: 1200,
  pfEmployerBp: 1200,
  pfWageCap: R(15000),
  esiEnabled: true,
  esiEmployeeBp: 75,
  esiEmployerBp: 325,
  esiWageLimit: R(21000),
  ptEnabled: true,
  ptAmount: R(200),
  overtimePerDay: R(800),
};
const base = {
  lines,
  activeDays: 30,
  monthDays: 30,
  basisDays: 25,
  lopDays: 0,
  overtimeDays: 0,
  adjustments: [],
  rules,
};

describe('payroll calculation', () => {
  it('a full month: PF on capped basic + DA, no ESI above the limit, PT and TDS', () => {
    const p = computePay(base);
    expect(p.gross).toBe(R(30000));
    expect(p.deductions.map((d) => [d.key, d.amount])).toEqual([
      ['pf', R(1800)],
      ['pt', R(200)],
      ['tds', R(1000)],
    ]);
    expect(p.net).toBe(R(27000));
    expect(p.employerCost).toBe(R(1800));
  });

  it('loss of pay cuts earnings by working days, rounded to rupees', () => {
    const p = computePay({ ...base, lopDays: 2.5 });
    // 10% of 25 working days
    expect(p.earnings.find((e) => e.key === 'basic')!.amount).toBe(R(18000));
    expect(p.gross).toBe(R(27000));
  });

  it('a part month (joined on the 16th) and overtime and arrears', () => {
    const p = computePay({
      ...base,
      activeDays: 15,
      overtimeDays: 1.5,
      adjustments: [{ key: 'arrears', label: 'Arrears', kind: 'earning', amount: R(500) }],
    });
    expect(p.earnings.find((e) => e.key === 'basic')!.amount).toBe(R(10000));
    expect(p.earnings.find((e) => e.key === 'overtime')!.amount).toBe(R(1200));
    expect(p.gross).toBe(R(15000 + 1200 + 500));
  });

  it('ESI applies at or below the wage limit, rounded up', () => {
    const p = computePay({
      ...base,
      lines: [{ key: 'basic', label: 'Basic pay', kind: 'earning', amount: R(12345) }],
    });
    expect(p.deductions.find((d) => d.key === 'esi')!.amount).toBe(R(93));
    expect(p.employer.find((e) => e.key === 'esi_employer')!.amount).toBe(R(402));
  });

  it('never deducts more than was earned', () => {
    const p = computePay({ ...base, lopDays: 25 });
    expect(p.gross).toBe(0);
    expect(p.net).toBe(0);
  });

  it('a structure needs basic pay and sane deductions', () => {
    const id = '0190f6a8-0000-7000-8000-000000000001';
    expect(
      salaryStructureSchema.safeParse({ membershipId: id, effectiveFrom: '2026-04-01', lines })
        .success,
    ).toBe(true);
    expect(
      salaryStructureSchema.safeParse({
        membershipId: id,
        effectiveFrom: '2026-04-01',
        lines: lines.slice(2),
      }).success,
    ).toBe(false);
  });
});
