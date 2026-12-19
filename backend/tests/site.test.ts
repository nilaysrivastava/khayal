import { describe, expect, it } from 'vitest';
import { keyForPath, serveSite } from '../src/site.js';

const files: Record<string, string> = {
  'index.html': '<!doctype html><title>Khayal</title>',
  'assets/index-abc.js': 'console.log(1)',
  'favicon.svg': '<svg/>',
};
const get = async (k: string) => (files[k] ? new TextEncoder().encode(files[k]) : null);

describe('HTTPS site serving via API Gateway + Lambda', () => {
  it('maps app routes to the shell and refuses path traversal', () => {
    expect(keyForPath('/')).toBe('index.html');
    expect(keyForPath('/demo')).toBe('index.html');
    expect(keyForPath('/assets/index-abc.js')).toBe('assets/index-abc.js');
    expect(keyForPath('/../secrets.json')).toBe('index.html');
  });
  it('serves the shell no-cache, hashed assets immutable, with security headers', async () => {
    const shell = await serveSite({ rawPath: '/' }, get);
    expect(shell.statusCode).toBe(200);
    expect(shell.headers['content-type']).toMatch(/text\/html/);
    expect(shell.headers['cache-control']).toBe('no-cache');
    expect(shell.headers['strict-transport-security']).toBeDefined();
    const js = await serveSite({ rawPath: '/assets/index-abc.js' }, get);
    expect(js.headers['cache-control']).toMatch(/immutable/);
    expect(js.body).toBe('console.log(1)');
  });
  it('a missing asset is a 404, never the HTML shell served as JavaScript', async () => {
    expect((await serveSite({ rawPath: '/assets/missing.js' }, get)).statusCode).toBe(404);
    expect((await serveSite({ rawPath: '/', requestContext: { http: { method: 'POST' } } }, get)).statusCode).toBe(405);
  });
});
