import { describe, expect, it } from 'vitest';
import { onlineClassHostOk } from './classwork.js';

describe('onlineClassHostOk', () => {
  it('allows the known meeting services only', () => {
    expect(onlineClassHostOk('https://meet.google.com/abc-defg-hij')).toBe(true);
    expect(onlineClassHostOk('https://us04web.zoom.us/j/123?pwd=x')).toBe(true);
    expect(onlineClassHostOk('https://teams.microsoft.com/l/meetup-join/x')).toBe(true);
    expect(onlineClassHostOk('http://meet.google.com/abc')).toBe(false);
    expect(onlineClassHostOk('https://meet.google.com.evil.example/abc')).toBe(false);
    expect(onlineClassHostOk('https://evilzoom.us/j/1')).toBe(false);
    expect(onlineClassHostOk('https://user:pw@zoom.us/j/1')).toBe(false);
    expect(onlineClassHostOk('javascript:alert(1)')).toBe(false);
  });
});
