import { it, expect, describe } from 'vitest';

import { parseTenantAddress, validateTenantConfig } from './tenant-address';

describe('parseTenantAddress', () => {
  it('assumes https and keeps only the origin', () => {
    expect(parseTenantAddress('acme.shiftpos.app')).toBe('https://acme.shiftpos.app');
    expect(parseTenantAddress('  https://Acme.ShiftPOS.app/dashboard?x=1 ')).toBe(
      'https://acme.shiftpos.app'
    );
    expect(parseTenantAddress('acme.example.com:8443/')).toBe('https://acme.example.com:8443');
  });

  it('allows http only on this computer', () => {
    expect(parseTenantAddress('localhost:3030')).toBe('http://localhost:3030');
    expect(parseTenantAddress('http://127.0.0.1:3030/x')).toBe('http://127.0.0.1:3030');
    expect(() => parseTenantAddress('http://acme.shiftpos.app')).toThrow(/https/);
  });

  it('refuses things that are not a web address', () => {
    expect(() => parseTenantAddress('')).toThrow(/Enter/);
    expect(() => parseTenantAddress('   ')).toThrow(/Enter/);
    expect(() => parseTenantAddress('acme shiftpos')).toThrow(/spaces/);
    expect(() => parseTenantAddress('acme')).toThrow(/full address/);
    expect(() => parseTenantAddress('ftp://acme.shiftpos.app')).toThrow();
    expect(() => parseTenantAddress('file:///etc/passwd')).toThrow();
    expect(() => parseTenantAddress('https://user:pw@acme.shiftpos.app')).toThrow();
    expect(() => parseTenantAddress(null)).toThrow();
  });
});

describe('validateTenantConfig', () => {
  const key = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJyb2xlIjoiYW5vbiJ9.abc_DEF-123';

  it('keeps the public fields, trimmed', () => {
    expect(
      validateTenantConfig({
        name: ' Acme ',
        supabaseUrl: 'https://abc.supabase.co/',
        supabaseAnonKey: key,
        extra: 'dropped',
      })
    ).toEqual({ name: 'Acme', supabaseUrl: 'https://abc.supabase.co', supabaseAnonKey: key });
  });

  it('accepts the new publishable keys and a missing name', () => {
    expect(
      validateTenantConfig({
        supabaseUrl: 'https://abc.supabase.co',
        supabaseAnonKey: 'sb_publishable_abcdefghijklmnop',
      }).name
    ).toBe('');
  });

  it('refuses a config that is not a tenant', () => {
    expect(() => validateTenantConfig(null)).toThrow(/not set up/);
    expect(() => validateTenantConfig({ supabaseUrl: '', supabaseAnonKey: key })).toThrow();
    expect(() =>
      validateTenantConfig({ supabaseUrl: 'http://abc.supabase.co', supabaseAnonKey: key })
    ).toThrow();
    expect(() =>
      validateTenantConfig({ supabaseUrl: 'https://abc.supabase.co', supabaseAnonKey: 'short' })
    ).toThrow();
    expect(() =>
      validateTenantConfig({ supabaseUrl: 'https://abc.supabase.co', supabaseAnonKey: `${key} x` })
    ).toThrow();
  });
});
