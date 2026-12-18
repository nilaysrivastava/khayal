import { describe, expect, it } from 'vitest';
import { configFromEnv, deriveApiBase } from '../src/config.js';
import { hashQuery, parseHash } from '../src/router.js';
import {
  friendlyAuthError, validateCode, validateConfirm, validateEmail, validatePassword,
} from '../src/auth.js';
import { normalizeMe } from '../src/api.js';

describe('env config / API base derivation', () => {
  it('prefers VITE_API_BASE and strips trailing slash', () => {
    expect(deriveApiBase({
      VITE_API_BASE: 'https://api.example.com/',
      VITE_API_URL: 'https://old.example.com/simulate',
    })).toBe('https://api.example.com');
  });
  it('back-compat: derives base from VITE_API_URL …/simulate', () => {
    expect(deriveApiBase({ VITE_API_URL: 'https://ekayw9aiuj.execute-api.ap-southeast-2.amazonaws.com/simulate' }))
      .toBe('https://ekayw9aiuj.execute-api.ap-southeast-2.amazonaws.com');
  });
  it('undefined when neither set; region defaults to Sydney', () => {
    expect(deriveApiBase({})).toBeUndefined();
    expect(configFromEnv({}).awsRegion).toBe('ap-southeast-2');
    expect(configFromEnv({ VITE_AWS_REGION: 'ap-southeast-2' }).awsRegion).toBe('ap-southeast-2');
  });
});

describe('hash routing (S3-hosting safe)', () => {
  it('maps known routes', () => {
    expect(parseHash('').name).toBe('landing');
    expect(parseHash('#/').name).toBe('landing');
    expect(parseHash('#/demo').name).toBe('demo');
    expect(parseHash('#/method').name).toBe('method');
    expect(parseHash('#/login').name).toBe('login');
    expect(parseHash('#/signup').name).toBe('signup');
    expect(parseHash('#/forgot').name).toBe('forgot');
    expect(parseHash('#/app').name).toBe('app');
    expect(parseHash('#/app/settings').name).toBe('settings');
    expect(parseHash('#/privacy').name).toBe('privacy');
  });
  it('unknown -> 404, trailing slash and query tolerated', () => {
    expect(parseHash('#/nope')).toEqual({ name: 'not-found', path: '/nope' });
    expect(parseHash('#/demo/').name).toBe('demo');
    expect(parseHash('#/login?notice=expired').name).toBe('login');
    expect(hashQuery('#/login?notice=expired').get('notice')).toBe('expired');
  });
  it('in-page anchors are not routes', () => {
    expect(parseHash('#tonight').name).toBe('not-found');
  });
});

describe('auth form validation', () => {
  it('email format', () => {
    expect(validateEmail('amma@example.com')).toBeNull();
    expect(validateEmail('not-an-email')).toBeTruthy();
    expect(validateEmail('')).toBeTruthy();
  });
  it('password >=8 with upper/lower/number', () => {
    expect(validatePassword('Khayal123')).toBeNull();
    expect(validatePassword('short1A')).toBeTruthy();
    expect(validatePassword('alllowercase1')).toBeTruthy();
    expect(validatePassword('ALLUPPER1')).toBeTruthy();
    expect(validatePassword('NoNumberHere')).toBeTruthy();
  });
  it('confirm match and 6-digit code', () => {
    expect(validateConfirm('Khayal123', 'Khayal123')).toBeNull();
    expect(validateConfirm('Khayal123', 'Khayal124')).toBeTruthy();
    expect(validateCode('123456')).toBeNull();
    expect(validateCode('12345')).toBeTruthy();
    expect(validateCode('abcdef')).toBeTruthy();
  });
});

describe('friendly Cognito error mapping', () => {
  it.each([
    'UserNotConfirmedException', 'NotAuthorizedException', 'UsernameExistsException',
    'CodeMismatchException', 'ExpiredCodeException', 'LimitExceededException',
    'InvalidPasswordException',
  ])('%s gets friendly copy and keeps its code', (code) => {
    const err = friendlyAuthError({ code, message: 'raw aws text' });
    expect(err.code).toBe(code);
    expect(err.message).not.toBe('raw aws text');
    expect(err.message.length).toBeGreaterThan(10);
  });
});

describe('GET /me normalization', () => {
  it('fills defaults and unwraps room records', () => {
    const me = normalizeMe({
      profile: { displayName: 'Priya', language: 'en' },
      rooms: [{ id: 'r1', room: { label: 'Amma ka kamra' } }, { id: 'r2', label: 'Papa ka kamra' }, null],
      history: [{ date: '2026-12-18', predictedMinC: 12.1, feedback: 'thand-lagi', simulated: false }],
      contract: { optedIn: true },
      family: [{ name: 'Priya', role: 'beti' }],
      preferences: { quietHours: '22-7' },
    });
    expect(me.rooms.map((r) => r.id)).toEqual(['r1', 'r2']);
    expect(me.contract).toMatchObject({ optedIn: true, approvals: 0 });
    expect(me.family[0].name).toBe('Priya');
    expect(me.history).toHaveLength(1);
  });
  it('empty payload -> empty rooms, default family', () => {
    const me = normalizeMe(null);
    expect(me.rooms).toEqual([]);
    expect(me.family.length).toBeGreaterThan(0);
  });
});
