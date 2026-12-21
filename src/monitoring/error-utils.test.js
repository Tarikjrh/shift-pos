import { it, expect, describe } from 'vitest';

import { ApiError } from 'src/api/errors';

import {
  scrubUrl,
  scrubText,
  scrubEvent,
  shouldReport,
  normalizeError,
  scrubBreadcrumb,
  errorFingerprint,
} from './error-utils';

describe('shouldReport', () => {
  it('reports bugs: thrown errors and server failures', () => {
    expect(shouldReport(new TypeError("Cannot read properties of undefined (reading 'x')"))).toBe(
      true
    );
    expect(shouldReport(new ApiError({ message: 'boom', status: 500 }))).toBe(true);
    expect(shouldReport(new ApiError({ message: 'odd', code: 'XX000' }))).toBe(true);
  });

  it('not the user’s doing or expected answers', () => {
    expect(
      shouldReport(new ApiError({ message: 'Missing permission: sales.refund', code: '42501' }))
    ).toBe(false);
    expect(shouldReport(new ApiError({ message: 'Which sale?', code: '22023' }))).toBe(false);
    expect(
      shouldReport(new ApiError({ message: 'not found', code: 'PGRST116', status: 406 }))
    ).toBe(false);
    expect(shouldReport(new ApiError({ message: 'conflict', status: 409 }))).toBe(false);
    const cancelled = new Error('Approval cancelled');
    cancelled.name = 'ApprovalCancelled';
    expect(shouldReport(cancelled)).toBe(false);
    expect(shouldReport(null)).toBe(false);
  });

  it('not a lost connection, but yes when the app’s own code fails to load', () => {
    expect(shouldReport(new TypeError('Failed to fetch'))).toBe(false);
    expect(
      shouldReport(
        new TypeError('Failed to fetch dynamically imported module: https://x/assets/a.js')
      )
    ).toBe(true);
  });
});

describe('errorFingerprint', () => {
  const stack = (file) =>
    `TypeError: x\n    at render (https://acme.shiftpos.app/assets/${file}:12:345)\n    at other (b.js:1:1)`;

  it('groups the same error across ids, numbers and builds', () => {
    const a = errorFingerprint({
      kind: 'TypeError',
      message: 'Sale 3f1c2b9a-1111-2222-3333-444455556666 has 3 items',
      stack: stack('index-DT9PeVUj.js'),
    });
    const b = errorFingerprint({
      kind: 'TypeError',
      message: 'Sale 9a9a9a9a-1111-2222-3333-444455556666 has 12 items',
      stack: stack('index-K2MVxQho.js'),
    });
    expect(a).toBe(b);
    expect(a).toMatch(/^[0-9a-f]{16}$/);
  });

  it('tells different errors apart', () => {
    expect(errorFingerprint({ kind: 'TypeError', message: 'a' })).not.toBe(
      errorFingerprint({ kind: 'RangeError', message: 'a' })
    );
  });
});

describe('normalizeError', () => {
  it('handles errors, objects and anything else', () => {
    expect(normalizeError(new RangeError('too far')).kind).toBe('RangeError');
    expect(normalizeError({ name: 'X', message: 'y' })).toEqual({
      kind: 'X',
      message: 'y',
      stack: null,
    });
    expect(normalizeError('plain')).toEqual({ kind: 'Error', message: 'plain', stack: null });
    expect(normalizeError(new Error('x'.repeat(5000))).message).toHaveLength(1000);
  });
});

describe('personal data', () => {
  it('drops query strings from URLs', () => {
    expect(
      scrubUrl('https://x.supabase.co/rest/v1/clients?search=ilike.*mona*&phone=eq.%2B9613')
    ).toBe('https://x.supabase.co/rest/v1/clients');
    expect(scrubUrl('app://shiftpos/dashboard/clients#top')).toBe(
      'app://shiftpos/dashboard/clients'
    );
  });

  it('keeps only the user id, the page and clean breadcrumbs in events', () => {
    const event = scrubEvent({
      user: { id: 'staff-1', email: 'mona@x.com', ip_address: '1.2.3.4' },
      request: {
        url: 'https://a/b?q=mona',
        headers: { Authorization: 'Bearer x' },
        cookies: 'a=b',
      },
      breadcrumbs: [
        {
          category: 'fetch',
          data: { url: 'https://x/rest/v1/clients?search=mona', method: 'GET' },
        },
        { category: 'console', level: 'log', message: 'hello', data: { arguments: ['secret'] } },
        { category: 'console', level: 'error', message: 'bad', data: { arguments: ['secret'] } },
        { category: 'navigation', data: { from: '/a?x=1', to: '/b?y=2' } },
      ],
    });
    expect(event.user).toEqual({ id: 'staff-1' });
    expect(event.request).toEqual({ url: 'https://a/b' });
    expect(event.breadcrumbs).toEqual([
      { category: 'fetch', data: { url: 'https://x/rest/v1/clients', method: 'GET' } },
      { category: 'console', level: 'error', message: 'bad', data: undefined },
      { category: 'navigation', data: { from: '/a', to: '/b' } },
    ]);
    expect(scrubBreadcrumb({ category: 'console', level: 'info' })).toBeNull();
  });

  it('masks emails and phone numbers in messages, keeps short numbers', () => {
    expect(scrubText('client 03 123 456 / +961 3 123456, mona@example.com owes 25 USD')).toBe(
      'client <number> / <number>, <email> owes 25 USD'
    );
    const event = scrubEvent({
      message: 'call 70123456',
      exception: { values: [{ type: 'Error', value: 'for mona@example.com' }] },
    });
    expect(event.message).toBe('call <number>');
    expect(event.exception.values[0].value).toBe('for <email>');
  });
});
