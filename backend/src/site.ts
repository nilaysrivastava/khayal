import { GetObjectCommand, S3Client } from '@aws-sdk/client-s3';

/**
 * HTTPS front door for the web app (WristHeat's pattern): when CloudFront is
 * denied on a brand-new AWS project, API Gateway already serves HTTPS, so a
 * tiny Lambda reads the built app from the private-to-read site bucket and
 * returns it. The browser gets a secure context — clipboard, Web Share and
 * audio autoplay rules all behave — with no fake certificate and no extra
 * service. Hash routing means every app route is "/" to the server.
 */

const TYPES: Record<string, string> = {
  html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8',
  svg: 'image/svg+xml', json: 'application/json', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg',
  webp: 'image/webp', ico: 'image/x-icon', mp3: 'audio/mpeg', txt: 'text/plain; charset=utf-8',
  webmanifest: 'application/manifest+json', woff2: 'font/woff2',
};
const TEXT = /^(text\/|application\/(json|manifest)|image\/svg)/;

export const SECURITY_HEADERS: Record<string, string> = {
  'strict-transport-security': 'max-age=31536000',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'permissions-policy': 'camera=(), microphone=(), geolocation=()',
  'x-frame-options': 'DENY',
};

/** Map a request path to a bucket key; anything without an extension is the app shell. */
export function keyForPath(path: string | undefined): string {
  const clean = (path ?? '/').split('?')[0].replace(/\/+/g, '/');
  if (clean === '/' || clean === '' || !/\.[a-z0-9]+$/i.test(clean)) return 'index.html';
  const key = clean.replace(/^\//, '');
  if (key.split('/').some((seg) => seg === '..' || seg === '.')) return 'index.html';
  return key;
}

export interface SiteEvent { rawPath?: string; requestContext?: { http?: { method?: string } } }
export interface SiteResult { statusCode: number; headers: Record<string, string>; body: string; isBase64Encoded?: boolean }

export async function serveSite(
  event: SiteEvent,
  getObject: (key: string) => Promise<Uint8Array | null>,
): Promise<SiteResult> {
  const method = event.requestContext?.http?.method ?? 'GET';
  if (method !== 'GET' && method !== 'HEAD') return { statusCode: 405, headers: SECURITY_HEADERS, body: '' };
  let key = keyForPath(event.rawPath);
  let bytes = await getObject(key);
  if (!bytes && key !== 'index.html') {
    // Unknown asset path: a real 404, not the app shell (avoids serving HTML as JS).
    return { statusCode: 404, headers: { ...SECURITY_HEADERS, 'content-type': 'text/plain' }, body: 'not found' };
  }
  if (!bytes) { key = 'index.html'; bytes = await getObject(key); }
  if (!bytes) return { statusCode: 503, headers: SECURITY_HEADERS, body: 'site not uploaded yet' };
  const ext = key.split('.').pop()!.toLowerCase();
  const type = TYPES[ext] ?? 'application/octet-stream';
  const immutable = key.startsWith('assets/');
  const headers = {
    ...SECURITY_HEADERS, 'content-type': type,
    'cache-control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache',
  };
  if (TEXT.test(type)) return { statusCode: 200, headers, body: Buffer.from(bytes).toString('utf8') };
  return { statusCode: 200, headers, body: Buffer.from(bytes).toString('base64'), isBase64Encoded: true };
}

let s3: S3Client | null = null;
export const handler = async (event: SiteEvent): Promise<SiteResult> => {
  const bucket = process.env.SITE_BUCKET;
  if (!bucket) return { statusCode: 503, headers: SECURITY_HEADERS, body: 'SITE_BUCKET not configured' };
  s3 ??= new S3Client({ region: process.env.KHAYAL_REGION ?? process.env.AWS_REGION });
  return serveSite(event, async (key) => {
    try {
      const res = await s3!.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
      return res.Body ? await res.Body.transformToByteArray() : null;
    } catch (err) {
      const name = (err as { name?: string }).name;
      if (name === 'NoSuchKey' || name === 'AccessDenied' || name === 'NotFound') return null;
      throw err;
    }
  });
};
