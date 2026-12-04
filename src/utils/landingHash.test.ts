import { afterEach, describe, expect, it, vi } from 'vitest';

async function land(pathname: string, hash: string) {
  vi.resetModules();
  vi.stubGlobal('window', { location: { pathname, hash } });
  return import('./landingHash');
}

describe('what an email link opened /login with', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('is remembered until the login page has shown it', async () => {
    const page = await land('/login', '#type=email_change');
    expect(page.getLoginLandingHash()).toBe('#type=email_change');
    page.forgetLoginLandingHash();
    expect(page.getLoginLandingHash()).toBe('');
  });

  it('ignores links meant for another page, such as a password reset', async () => {
    expect((await land('/reset-password', '#error=access_denied')).getLoginLandingHash()).toBe('');
  });
});
