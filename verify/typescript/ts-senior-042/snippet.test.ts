// Bug harness for the portal's return step. The ticket is a credential, so the only hosts that may
// receive it are example.com and its subdomains. On the original the host test compares characters,
// so registrable look-alike domains that end in "example.com" receive the ticket: the first block
// fails. The second block pins what the check already gets right (real subdomains, relative paths,
// and the inputs it refuses), so it passes on both versions.
import { describe, expect, it } from 'vitest';
import { loadTarget } from '../../_lib/target';

const { returnToApp } = await loadTarget<typeof import('./original')>(import.meta.url);

const go = (returnTo: string | undefined) => returnToApp('u-42', returnTo);
const FALLBACK = 'https://app.example.com/?ticket=ST-u-42';

describe('a look-alike domain never receives the ticket', () => {
  for (const returnTo of [
    'https://evilexample.com/welcome',
    'https://myexample.com/',
    'https://shop-example.com/cart?x=1',
    'https://EVILEXAMPLE.COM/',
    '//notexample.com/login',
  ]) {
    it(`sends ${returnTo} to the fallback`, async () => {
      expect(await go(returnTo)).toBe(FALLBACK);
    });
  }
});

describe('behavior the host test already gets right', () => {
  it('returns to a company subdomain with the ticket added', async () => {
    expect(await go('https://billing.example.com/invoices')).toBe(
      'https://billing.example.com/invoices?ticket=ST-u-42',
    );
    expect(await go('https://eu.docs.example.com/a/b#top')).toBe(
      'https://eu.docs.example.com/a/b?ticket=ST-u-42#top',
    );
  });

  it('returns to the bare company domain', async () => {
    expect(await go('https://example.com/pricing')).toBe('https://example.com/pricing?ticket=ST-u-42');
  });

  it('resolves a relative path against the default app', async () => {
    expect(await go('/settings/profile')).toBe(
      'https://app.example.com/settings/profile?ticket=ST-u-42',
    );
  });

  it('keeps the query string and replaces a ticket already in it', async () => {
    expect(await go('https://app.example.com/inbox?tab=open&ticket=forged')).toBe(
      'https://app.example.com/inbox?tab=open&ticket=ST-u-42',
    );
  });

  it('sends other hosts and smuggling tricks to the fallback', async () => {
    for (const returnTo of [
      'https://attacker.net/',
      'https://example.com.attacker.net/',
      '//attacker.net/login',
      '/\\attacker.net/login',
      'http://docs.example.com/',
      'https://app.example.com:8443/',
      'https://user:pw@app.example.com/',
      'javascript:alert(1)',
      'https://',
      '',
      undefined,
      `https://app.example.com/${'a'.repeat(2048)}`,
    ]) {
      expect(await go(returnTo)).toBe(FALLBACK);
    }
  });
});
