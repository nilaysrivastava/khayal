import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { motion } from 'motion/react';
import {
  CalendarClock, Download, Eye, EyeOff, HeartHandshake, Home, LogOut, Menu, MoonStar, X,
  Plus, ShieldCheck, Sunrise, Trash2, TriangleAlert, Volume2,
} from 'lucide-react';
import demo from '../../contracts/demo-room.json';
import { decideTonight, type NightWeather, type RoomProfile } from '../../engine/src/index.js';
import { AUTH_CONFIGURED } from './config.js';
import {
  AuthError, confirmForgotPassword, confirmSignUp, forgotPassword, resendCode,
  signIn, signUp, validateCode, validateConfirm, validateEmail, validatePassword,
  type AuthUser,
} from './auth.js';
import type { MeData, ProfileUpdate } from './api.js';
import { STR, type FamilyMember, type Lang } from './lib.js';
import { navigate } from './router.js';
import { LiveDemoNext, MenuSheet, NumberTicker, Reveal, Segmented, Skeleton, SpotlightCard, Toggle } from './components.js';
import type { SaveState } from './Console.js';

/* ---------------- shell: nav + footer ---------------- */
export function TopNav({ user, route, onSignOut }: {
  user: AuthUser | null; route: string; onSignOut: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);
  useEffect(() => { setOpen(false); }, [route]);
  const link = (path: string, label: string) => (
    <a key={path} href={`#${path}`} aria-current={route === path.slice(1) ? 'page' : undefined}
      className={`nav-link ${route === path.slice(1) ? 'active' : ''}`}>{label}</a>
  );
  const links = (
    <>
      {link('/demo', 'Demo')}
      {link('/method', 'Method')}
      {user ? (
        <>
          {link('/app', 'Open app')}
          <span className="nav-user"><span className="avatar" aria-hidden>{(user.name || user.email || '?').trim().charAt(0).toUpperCase()}</span>
            <span className="nav-email">{user.email}</span></span>
          <button className="btn small nav-btn" onClick={onSignOut}><LogOut size={16} /> Sign out</button>
        </>
      ) : (
        <>
          {link('/login', 'Sign in')}
          <a className="btn small primary nav-cta" href="#/signup">Create account</a>
        </>
      )}
    </>
  );
  return (
    <header className={`topnav-wrap ${scrolled ? 'scrolled' : ''}`}>
      <div className="topnav">
        <a className="brand" href="#/" aria-label="Khayal home">
          <MoonStar size={22} aria-hidden /> Khayal <span className="brand-hi">ख़याल</span>
        </a>
        <nav aria-label="Main" className="nav-desktop">{links}</nav>
        <div className="nav-mobile">
          {route !== 'demo' && <a className="btn small primary nav-cta" href="#/demo">Demo</a>}
          <button className="icon-btn" aria-label="Open menu" aria-expanded={open} onClick={() => setOpen(true)}>
            <Menu size={24} />
          </button>
        </div>
      </div>
      <MenuSheet open={open} onClose={() => setOpen(false)}>
        <div className="sheet-head">
          <span className="brand"><MoonStar size={22} aria-hidden /> Khayal</span>
          <button className="icon-btn" aria-label="Close menu" onClick={() => setOpen(false)}><X size={24} /></button>
        </div>
        <nav aria-label="Main" className="sheet-nav" onClick={(e) => { if ((e.target as HTMLElement).closest('a')) setOpen(false); }}>
          {link('/', 'Home')}
          {links}
        </nav>
      </MenuSheet>
    </header>
  );
}

export function Footer() {
  return (
    <footer className="site-footer">
      <p><strong>Khayal</strong> · Door rehkar bhi, Amma ka khayal.</p>
      <nav aria-label="Footer">
        <a href="#/demo">Demo</a><a href="#/method">Method &amp; honesty</a>
        <a href="#/privacy">Privacy &amp; terms</a><a href="#/login">Sign in</a>
      </nav>
      <p className="muted-light">
        Khayal is a planning aid, not a medical device and not a thermometer.
        Estimates come from a thermal model and a weather forecast — always use
        your own judgement for Amma’s safety. Built on AWS (Sydney, ap-southeast-2)
        for WeMakeDevs Winter Hacks.
      </p>
    </footer>
  );
}

/* ---------------- landing ---------------- */
export function LandingPage({ user, lang, onLangChange }: {
  user: AuthUser | null; lang: Lang; onLangChange: (l: Lang) => void;
}) {
  const t = STR[lang];
  const decision = useMemo(
    () => decideTonight(demo.room as RoomProfile, demo.weather as NightWeather), []);
  const chosen = decision.chosen;
  return (
    <div className="landing">
      <section className="landing-hero">
        <motion.div initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }}
          transition={{ type: 'spring', stiffness: 80, damping: 16 }}>
          <p className="eyebrow"><MoonStar size={16} /> Winter digital twin of one room</p>
          <h1>Will Amma’s room be warm enough tonight?</h1>
          <p className="tagline">{t.tagline}</p>
          <p className="sub">
            Khayal simulates her one room every evening — sun, draughts, heater,
            temperature at the bed — and gives the family <strong>one clear action</strong>{' '}
            before the cold arrives. Amma hears it as a calm Hindi voice message and
            replies with one tap. Most nights, Khayal says almost nothing. That is the point.
          </p>
          <div className="hero-ctas">
            <a className="btn primary big-cta" href="#/demo">Try the demo — no sign-in</a>
            {user
              ? <a className="btn big-cta ghost-cta" href="#/app">Open your app</a>
              : <a className="btn big-cta ghost-cta" href="#/signup">Create account</a>}
          </div>
          <div className="hero-controls">
            <Segmented id="landing-lang" ariaLabel="Language" value={lang} onChange={onLangChange}
              options={[{ value: 'hi', label: 'हिंदी / Hinglish' }, { value: 'en', label: 'English' }]} />
          </div>
        </motion.div>

        <motion.aside className="verdict-card" aria-label="Simulated demo verdict preview"
          initial={{ opacity: 0, y: 28, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ delay: 0.18, type: 'spring', stiffness: 90, damping: 16 }}>
          <div className="row between wrap" style={{ marginTop: 0 }}>
            <span className={`risk risk-${decision.risk}`}>
              {decision.risk.toUpperCase()} · Needs action tonight
            </span>
            <span className="badge badge-amber">recorded night</span>
          </div>
          <p className="verdict-temp">
            <NumberTicker value={decision.baseline.minBed.p50} suffix="°C" />
            <span> coldest at the bed tonight<br />
              <small>({decision.baseline.minBed.p10}–{decision.baseline.minBed.p90}°C across {decision.baseline.runs} simulated versions of the night)</small>
            </span>
          </p>
          {chosen && (
            <p className="verdict-fix">
              <strong>One thing:</strong> {lang === 'hi' ? chosen.titleHi : chosen.titleEn} —{' '}
              <strong>+{chosen.improvementC}°C</strong> expected,{' '}
              <strong>{chosen.oneTimeCostInr ? `₹${chosen.oneTimeCostInr}` : '₹0'}</strong>
              {chosen.nightlyCostInr ? ` + ₹${chosen.nightlyCostInr}/night` : ''},{' '}
              helps in {Math.round(chosen.robustness * 100)}% of simulated nights.
            </p>
          )}
          <p className="muted">Lucknow, 19 Dec 2025 — one year ago tonight. Real hourly temperatures
            (Open-Meteo archive), SIMULATED demo room. Estimate hai, thermometer nahi.</p>
          <a className="btn" href="#/demo">See tonight in the demo ↓</a>
        </motion.aside>
      </section>

      <Reveal>
        <SpotlightCard>
          <h2 id="why-heading">Why one room, why tonight</h2>
          <div className="evidence-grid">
            <div><strong className="evidence-num">18°C</strong>
              <p>WHO’s healthy-home guideline for cold seasons — and it says older people may need warmer.
                Khayal plans against 16°C and 13°C at the bed.{' '}
                <a href="https://www.ncbi.nlm.nih.gov/books/NBK535294/" target="_blank" rel="noreferrer">WHO Housing &amp; Health Guidelines, 2018</a></p></div>
            <div><strong className="evidence-num">~800</strong>
              <p>deaths a year in India are recorded as “exposure to cold” (NCRB, 2013–2022 average) — counted
                as an undercount by researchers.{' '}
                <a href="https://thewire.in/environment/over-800-died-every-year-average-exposure-to-the-cold" target="_blank" rel="noreferrer">The Wire, NCRB data</a></p></div>
            <div><strong className="evidence-num">Mild cold</strong>
              <p>does more harm than cold waves: moderate cold, not extreme cold, drives most temperature-linked deaths in India —
                exactly the 11–13°C night no alert covers.{' '}
                <a href="https://india.mongabay.com/2019/02/mildly-cold-weather-more-devastating-than-extreme-temperatures-finds-study/" target="_blank" rel="noreferrer">Mongabay India, on a Lancet Planetary Health study</a></p></div>
          </div>
          <p className="muted">A city forecast says 9°C outside. Nobody tells you it will be 12°C at Amma’s bed, by her draughty north window — or that ₹150 of foam tape fixes most of it.
            Khayal claims no prevented illness. Yet.</p>
        </SpotlightCard>
      </Reveal>

      <Reveal>
        <section aria-labelledby="how-heading">
          <h2 id="how-heading" className="section-title">How it works</h2>
          <div className="steps-grid">
            {[
              { icon: <Home size={26} />, title: '1 · Profile the room once',
                body: 'Five questions, one minute: size, window direction, draughts, heater, bedding. No camera, no sensors, no location tracking. Amma never touches an app.' },
              { icon: <CalendarClock size={26} />, title: '2 · 6pm simulation, one decision',
                body: 'Every evening Khayal runs an ensemble of simulated nights for that one room and picks at most one action that helps in at least 80% of scenarios, ranked by warmth per rupee. Green means silence.' },
              { icon: <Volume2 size={26} />, title: '3 · Amma hears it, morning learns',
                body: 'Amma gets one calm Hindi voice message (Amazon Polly, Kajal) and taps kar diya / nahi ho paya / thand lag rahi hai. Next morning, one tap calibrates the room model. Har raat, ye apni galti se seekhta hai.' },
            ].map((s) => (
              <SpotlightCard key={s.title}>
                <p className="step-icon">{s.icon}</p>
                <h3>{s.title}</h3>
                <p>{s.body}</p>
              </SpotlightCard>
            ))}
          </div>
        </section>
      </Reveal>

      <Reveal>
        <SpotlightCard>
          <h2>What is live, what is demo, what is next</h2>
          <LiveDemoNext />
          <p className="muted">Estimated running cost at demo scale: under $1/month (serverless, pay-per-request).</p>
        </SpotlightCard>
      </Reveal>

      <Reveal>
        <SpotlightCard>
          <h2><ShieldCheck size={22} /> Method, briefly</h2>
          <p>
            A lumped-capacitance thermal model (walls, window, draughts, heater, winter
            sun by window direction) run as an ensemble over weather and room uncertainty.
            The shaded band is the honest answer; the line is just its middle. 13°C / 16°C
            are planning thresholds for an older person’s bedroom, not medical advice.
            Khayal only recommends from a fixed allowlist — never an angithi, never a gas
            heater in a sealed room, never a heater unattended all night. That policy is
            deterministic code with tests, not a model’s discretion.
          </p>
          <a className="btn" href="#/method">Read the full method &amp; honesty notes</a>
        </SpotlightCard>
      </Reveal>

      <Reveal>
        <SpotlightCard>
          <h2><Sunrise size={22} /> Questions families ask</h2>
          <div className="faq">
            {[
              ['Do I need an account?', 'Not for the demo — it runs with a simulated room and no sign-in. An account saves your real room profile, history and family circle so Khayal can check every evening.'],
              ['Does Amma need an app or a smartphone account?', 'No. Amma needs no account and no app. She hears one voice message in her language and replies with one tap — kar diya, nahi ho paya, or thand lag rahi hai.'],
              ['Is this medical advice?', 'No. Khayal is a planning aid, not a medical device and not a thermometer. It estimates tonight’s bed-zone temperature from a model and a forecast. The 13°C / 16°C lines are planning thresholds, not diagnosis or a guarantee of safety.'],
              ['What does it cost?', 'The demo is free. At demo scale the AWS running cost is under $1/month (serverless, pay-per-request). The fixes Khayal suggests are ranked by warmth per rupee — tonight’s demo fix costs ₹150 once.'],
              ['What data do you keep?', 'Only what you give it: your email, room profile, morning check-ins and family circle names/roles, stored in AWS Sydney (ap-southeast-2). No camera, no location tracking. You can export everything as JSON or delete your account in Settings. See Privacy.'],
              ['Hindi chalega?', 'Bilkul. The family view toggles between Hindi/Hinglish and English, and Amma’s voice message is Hindi (Amazon Polly, Kajal). Door rehkar bhi, Amma ka khayal.'],
            ].map(([q, a]) => (
              <details key={q}><summary>{q}</summary><p>{a}</p></details>
            ))}
          </div>
          <div className="row wrap">
            <a className="btn primary" href="#/demo">Try the demo</a>
            {!user && <a className="btn" href="#/signup">Create account</a>}
          </div>
        </SpotlightCard>
      </Reveal>
    </div>
  );
}

/* ---------------- method ---------------- */
export function MethodPage() {
  return (
    <div className="page">
      <p className="eyebrow"><ShieldCheck size={16} /> Method &amp; honesty</p>
      <h1 className="page-title">How Khayal estimates a room it has never measured</h1>
      <p className="sub left">
        Estimate hai, thermometer nahi. This page says exactly what the model is,
        where its numbers come from, and what it refuses to claim.
      </p>
      <Reveal>
        <SpotlightCard>
          <h2>The thermal model</h2>
          <ul>
            <li>A <strong>lumped-capacitance room model</strong>: walls, window area and direction
              (winter sun gain), draught loss, heater power and hours, top-floor and insulation
              effects, and a bed-zone gradient — the temperature at the bed is what matters,
              not the room average.</li>
            <li>Every evening it runs an <strong>ensemble of simulated nights</strong> over weather
              error and room uncertainty. The shaded band (p10–p90) is the honest answer;
              anyone showing a single exact number for an unmeasured room is guessing with confidence.</li>
            <li>Interventions are ranked by <strong>warmth per rupee</strong> with paired-ensemble
              robustness: the chosen fix must help in at least 80% of simulated nights.
              One decision a night maximum; quiet unless red.</li>
            <li><strong>Morning feedback calibrates</strong> that room’s model — theek tha / thand
              lagi / zyada garam adjusts its heat-loss factor. Har raat, ye apni galti se seekhta hai.</li>
          </ul>
        </SpotlightCard>
      </Reveal>
      <Reveal>
        <SpotlightCard>
          <h2>Thresholds &amp; guardrails</h2>
          <ul>
            <li>13°C / 16°C are <strong>planning thresholds</strong> for an older person’s bedroom —
              not medical advice, diagnosis, or a guarantee of safety.</li>
            <li>Khayal only recommends from a <strong>fixed allowlist</strong>. It will never suggest
              an angithi, a gas heater in a sealed room, or a heater left on unattended all
              night. That policy is deterministic code with tests, not the model’s discretion.</li>
            <li>The LLM (Bedrock Nova Lite, Sydney) only <em>words</em> the explanation. A verifier
              checks every number against tool outputs and rejects banned advice, falling back
              to a labelled template. Policy lives in code, never in the model.</li>
            <li>The verifier rejects any model draft that uses a temperature or rupee amount the tools did
              not produce, names a different or second action, or contains banned advice. Tested with
              lying drafts in <code>backend/tests/trust.test.ts</code>.</li>
            <li>Contact is deterministic (<code>engine/src/policy.ts</code>): green is silent, amber waits
              in the app, red asks the family first. Amma is never contacted without her opt-in; after the
              family approves the same fix twice, Amma hears it directly and nobody is woken.</li>
          </ul>
        </SpotlightCard>
      </Reveal>
      <Reveal>
        <SpotlightCard>
          <h2>Weather &amp; provenance</h2>
          <ul>
            <li>Every number says where it came from: <strong>RECORDED</strong> (a real past night from the
              Open-Meteo historical archive), <strong>LIVE</strong> (tonight’s forecast, with source,
              coordinates and fetch time), <strong>SIMULATED</strong> (the demo room, seeded history) or
              <strong> MEASURED</strong> (your thermometer reading at dawn).</li>
            <li>The demo night is <strong>Lucknow, 19 Dec 2025</strong> — real hourly temperatures, replayed so
              judges see the same RED night and the same one fix every time. The 7-night strip is the real
              week that followed (19–25 Dec 2025): some nights red, some amber — Khayal only speaks on red.</li>
            <li>“Live tonight” and the nightly 6pm run use the real <strong>Open-Meteo</strong> hourly forecast
              for the room’s city, 18:00 → 08:00 Asia/Kolkata. A forecast older than 12 hours gives no advice.</li>
            <li>If live weather cannot be fetched, Khayal falls back to the recorded night
              <strong> and says so on screen</strong>, with the reason and a retry. No silent fallback, ever.
              The same rule applies to the AWS simulate API, Polly voice and Bedrock wording.</li>
            <li>Seeded past nights in the demo are labelled “simulated seed”. Your account’s
              history is only what you check in.</li>
          </ul>
        </SpotlightCard>
      </Reveal>
      <Reveal>
        <SpotlightCard>
          <h2>What is live, what is demo, what is next</h2>
          <LiveDemoNext />
          <p className="muted">We do not claim any prevented illness or measured impact. Yet.
            Thermal parameters are literature-typical defaults, calibrated per room from
            morning feedback — not yet validated against instrumented rooms.</p>
          <div className="row wrap">
            <a className="btn primary" href="#/demo">Try the demo</a>
            <a className="btn" href="#/privacy">Privacy &amp; terms</a>
          </div>
        </SpotlightCard>
      </Reveal>
    </div>
  );
}

/* ---------------- privacy ---------------- */
export function PrivacyPage() {
  return (
    <div className="page">
      <p className="eyebrow"><ShieldCheck size={16} /> Privacy &amp; terms</p>
      <h1 className="page-title">Family sees room warmth, not Amma’s life</h1>
      <Reveal>
        <SpotlightCard>
          <h2>What we store</h2>
          <ul>
            <li><strong>Account:</strong> your email and display name (Amazon Cognito), language preference.</li>
            <li><strong>Rooms:</strong> the profile you enter — size, window direction, draughts,
              heater, bedding, city, parent’s name as you type it.</li>
            <li><strong>History &amp; contract:</strong> morning check-ins, calibration state,
              approvals and opt-in.</li>
            <li><strong>Family circle:</strong> names and roles you enter for escalation order.</li>
            <li><strong>Amma’s link:</strong> a random, revocable token per room. Opening it shows only
              tonight’s message and plays its voice — no email, no room details, no history. Her taps
              (kar diya / nahi ho paya / thand lag rahi hai) are stored with a time so the family sees them.
              Revoking the link, deleting the room or deleting the account makes it stop working.</li>
          </ul>
          <h2>What we never collect</h2>
          <ul>
            <li>No camera, no microphone recording, no location tracking, no contacts.</li>
            <li>Amma needs no account and no app; nothing about her is tracked.</li>
            <li>Live weather comes from Open-Meteo for a city coordinate — your device location is never requested.</li>
          </ul>
          <h2>Where it lives</h2>
          <p>On AWS in <strong>Sydney (ap-southeast-2)</strong>: Cognito for sign-in, DynamoDB for
            your rooms/history, Lambda + API Gateway for simulation, S3 for voice files
            (30-day expiry). The public demo stores its state only in your browser’s
            localStorage and sends nothing to an account.</p>
          <h2>Your controls</h2>
          <ul>
            <li><strong>Export:</strong> Settings → Export my data downloads everything as JSON.</li>
            <li><strong>Delete:</strong> Settings → Delete account removes your rooms, history,
              contract and profile from the server and signs you out. This cannot be undone.</li>
            <li><strong>Consent:</strong> no message goes to Amma without the Khayal Contract opt-in,
              and she can stop it with one tap.</li>
          </ul>
        </SpotlightCard>
      </Reveal>
      <Reveal>
        <SpotlightCard>
          <h2>Terms, in plain words</h2>
          <ul>
            <li>Khayal is a <strong>planning aid</strong>, not a medical device, not a thermometer,
              and not an emergency service. Estimates can be wrong; use your own judgement
              and check on Amma directly when in doubt.</li>
            <li>Recommendations come from a fixed safety allowlist; never use combustion
              heating in a sealed room or leave heaters unattended overnight.</li>
            <li>The service is provided as-is during this hackathon build; features labelled
              demo/simulated are exactly that.</li>
            <li>One room per parent, by design. Whole-house modelling is out of scope.</li>
          </ul>
          <a className="btn primary" href="#/demo">Try the demo</a>
        </SpotlightCard>
      </Reveal>
    </div>
  );
}

/* ---------------- auth ---------------- */
function Field({ label, error, children, hint }: {
  label: string; error?: string | null; hint?: string; children: ReactNode;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
      {hint && !error && <small className="muted">{hint}</small>}
      {error && <small className="field-error" role="alert">{error}</small>}
    </label>
  );
}

type AuthStage = 'form' | 'verify' | 'forgot-code' | 'done';

export function AuthPage({ mode, notice, onSignedIn }: {
  mode: 'login' | 'signup' | 'forgot';
  notice?: string | null;
  onSignedIn: (user: AuthUser) => void;
}) {
  const [stage, setStage] = useState<AuthStage>('form');
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [code, setCode] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [errors, setErrors] = useState<Record<string, string | null>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const titles = {
    login: ['Welcome back', 'Sign in to see tonight’s verdict for Amma’s room.'],
    signup: ['Create your account', 'Save Amma’s room once; Khayal checks every evening.'],
    forgot: ['Reset your password', 'We will email you a 6-digit code.'],
  } as const;

  const run = async (fn: () => Promise<void>) => {
    setBusy(true); setFormError(null); setInfo(null);
    try { await fn(); }
    catch (err) {
      const e = err as AuthError;
      if (e.code === 'UserNotConfirmedException') {
        setStage('verify');
        setInfo('Your email is not verified yet. Enter the 6-digit code we sent you — or resend it below.');
      } else if (e.code === 'UsernameExistsException') {
        setFormError(`${e.message} `);
      } else {
        setFormError(e.message || 'Something went wrong. Please try again.');
      }
    } finally { setBusy(false); }
  };

  const submitForm = (ev: FormEvent) => {
    ev.preventDefault();
    const errs: Record<string, string | null> = { email: validateEmail(email) };
    if (mode !== 'forgot') errs.password = mode === 'signup' ? validatePassword(password) : (password ? null : 'Password is required.');
    if (mode === 'signup') errs.confirm = validateConfirm(password, confirm);
    setErrors(errs);
    if (Object.values(errs).some(Boolean)) return;
    void run(async () => {
      if (mode === 'login') onSignedIn(await signIn(email, password));
      else if (mode === 'signup') {
        const r = await signUp(email, password, name);
        if (r.needsConfirmation) { setStage('verify'); setInfo(`We emailed a 6-digit code to ${email}.`); }
        else onSignedIn(await signIn(email, password));
      } else {
        await forgotPassword(email);
        setStage('forgot-code'); setInfo(`We emailed a 6-digit code to ${email}.`);
      }
    });
  };

  const submitVerify = (ev: FormEvent) => {
    ev.preventDefault();
    const err = validateCode(code);
    setErrors({ code: err });
    if (err) return;
    void run(async () => {
      await confirmSignUp(email, code);
      if (password) onSignedIn(await signIn(email, password));
      else { setStage('done'); setInfo('Email verified. You can sign in now.'); }
    });
  };

  const submitForgotCode = (ev: FormEvent) => {
    ev.preventDefault();
    const errs = { code: validateCode(code), password: validatePassword(password), confirm: validateConfirm(password, confirm) };
    setErrors(errs);
    if (Object.values(errs).some(Boolean)) return;
    void run(async () => {
      await confirmForgotPassword(email, code, password);
      onSignedIn(await signIn(email, password));
    });
  };

  const pwField = (label: string, value: string, set: (v: string) => void, autoComplete: string, hint?: string) => (
    <Field label={label} error={errors.password} hint={hint}>
      <span className="pw-wrap">
        <input type={showPw ? 'text' : 'password'} value={value} autoComplete={autoComplete}
          aria-invalid={Boolean(errors.password)} onChange={(e) => set(e.target.value)} />
        <button type="button" className="pw-toggle" aria-label={showPw ? 'Hide password' : 'Show password'}
          onClick={() => setShowPw(!showPw)}>{showPw ? <EyeOff size={19} /> : <Eye size={19} />}</button>
      </span>
    </Field>
  );

  return (
    <div className="page auth-page">
      <SpotlightCard className="auth-card">
        <p className="eyebrow"><MoonStar size={16} /> Khayal account</p>
        <h1 className="page-title">
          {stage === 'verify' ? 'Verify your email' : stage === 'forgot-code' ? 'Set a new password' : titles[mode][0]}
        </h1>
        <p className="muted">
          {stage === 'verify' ? 'Enter the 6-digit code from your email.'
            : stage === 'forgot-code' ? 'Enter the code and choose a new password.'
            : titles[mode][1]}
        </p>
        {notice && stage === 'form' && <p className="weather-note fallback-note" role="status">{notice}</p>}
        {!AUTH_CONFIGURED && (
          <p className="weather-note fallback-note" role="alert">
            <TriangleAlert size={16} /> Sign-in is not configured in this build yet.
            The <a href="#/demo">public demo</a> works without an account.
          </p>
        )}
        {info && <p className="weather-note live-note" role="status">{info}</p>}
        {formError && (
          <p className="weather-note fallback-note" role="alert">{formError}
            {formError.includes('already exists') && <a href="#/login">Sign in</a>}
          </p>
        )}

        {stage === 'form' && (
          <form onSubmit={submitForm} noValidate>
            {mode === 'signup' && (
              <Field label="Your name (optional)">
                <input type="text" value={name} autoComplete="name" onChange={(e) => setName(e.target.value)} />
              </Field>
            )}
            <Field label="Email" error={errors.email}>
              <input type="email" value={email} autoComplete="email" aria-invalid={Boolean(errors.email)}
                onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
            </Field>
            {mode !== 'forgot' && pwField('Password', password, setPassword,
              mode === 'signup' ? 'new-password' : 'current-password',
              mode === 'signup' ? 'At least 8 characters, with upper-case, lower-case and a number.' : undefined)}
            {mode === 'signup' && (
              <Field label="Confirm password" error={errors.confirm}>
                <input type={showPw ? 'text' : 'password'} value={confirm} autoComplete="new-password"
                  aria-invalid={Boolean(errors.confirm)} onChange={(e) => setConfirm(e.target.value)} />
              </Field>
            )}
            <button className="btn primary auth-submit" type="submit" disabled={busy || !AUTH_CONFIGURED}>
              {busy ? 'Please wait…' : mode === 'login' ? 'Sign in' : mode === 'signup' ? 'Create account' : 'Email me a code'}
            </button>
          </form>
        )}

        {stage === 'verify' && (
          <form onSubmit={submitVerify} noValidate>
            <Field label="6-digit code" error={errors.code}>
              <input type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={6}
                value={code} aria-invalid={Boolean(errors.code)}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} placeholder="123456" />
            </Field>
            <button className="btn primary auth-submit" type="submit" disabled={busy}>
              {busy ? 'Verifying…' : 'Verify and continue'}
            </button>
            <button className="btn auth-submit" type="button" disabled={busy}
              onClick={() => void run(async () => { await resendCode(email); setInfo(`New code sent to ${email}.`); })}>
              Resend code
            </button>
          </form>
        )}

        {stage === 'forgot-code' && (
          <form onSubmit={submitForgotCode} noValidate>
            <Field label="6-digit code" error={errors.code}>
              <input type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={6}
                value={code} aria-invalid={Boolean(errors.code)}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} placeholder="123456" />
            </Field>
            {pwField('New password', password, setPassword, 'new-password',
              'At least 8 characters, with upper-case, lower-case and a number.')}
            <Field label="Confirm new password" error={errors.confirm}>
              <input type={showPw ? 'text' : 'password'} value={confirm} autoComplete="new-password"
                aria-invalid={Boolean(errors.confirm)} onChange={(e) => setConfirm(e.target.value)} />
            </Field>
            <button className="btn primary auth-submit" type="submit" disabled={busy}>
              {busy ? 'Please wait…' : 'Set password and sign in'}
            </button>
            <button className="btn auth-submit" type="button" disabled={busy}
              onClick={() => void run(async () => { await forgotPassword(email); setInfo(`New code sent to ${email}.`); })}>
              Resend code
            </button>
          </form>
        )}

        {stage === 'done' && <a className="btn primary auth-submit" href="#/login">Go to sign in</a>}

        <nav className="auth-links" aria-label="Account">
          {mode !== 'login' && <a href="#/login">Already have an account? Sign in</a>}
          {mode !== 'signup' && <a href="#/signup">New to Khayal? Create account</a>}
          {mode !== 'forgot' && <a href="#/forgot">Forgot password?</a>}
          <a href="#/demo">Or try the demo without signing in</a>
        </nav>
      </SpotlightCard>
    </div>
  );
}

/* ---------------- settings ---------------- */
export function SettingsPage({ me, user, lang, onLangChange, saveState, onSave, onExport, onDeleteAccount }: {
  me: MeData;
  user: AuthUser;
  lang: Lang;
  onLangChange: (l: Lang) => void;
  saveState: SaveState;
  onSave: (update: ProfileUpdate) => Promise<void>;
  onExport: () => Promise<void>;
  onDeleteAccount: () => Promise<void>;
}) {
  const [displayName, setDisplayName] = useState(me.profile.displayName ?? user.name ?? '');
  const [family, setFamily] = useState<FamilyMember[]>(me.family);
  const [optedIn, setOptedIn] = useState(me.contract.optedIn);
  const [deleteText, setDeleteText] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [savedNote, setSavedNote] = useState<string | null>(null);

  const wrap = async (key: string, fn: () => Promise<void>, ok?: string) => {
    setBusy(key); setError(null); setSavedNote(null);
    try { await fn(); if (ok) setSavedNote(ok); }
    catch (err) { setError(err instanceof Error ? err.message : 'Something went wrong. Please retry.'); }
    finally { setBusy(null); }
  };

  const save = () => wrap('save', () => onSave({
    displayName: displayName.trim(),
    language: lang,
    contract: { ...me.contract, optedIn },
    family: family.map((f) => ({ ...f, name: f.name.trim(), role: f.role.trim() })).filter((f) => f.name),
    preferences: me.preferences,
  }), 'Settings saved ✓');

  return (
    <div className="page">
      <p className="eyebrow"><HeartHandshake size={16} /> Your account</p>
      <h1 className="page-title">Settings</h1>
      <p className="sub left">Signed in as {user.email}. Rooms: {me.rooms.length} · history entries: {me.history.length}.</p>
      {error && (
        <p className="weather-note fallback-note" role="alert">{error}{' '}
          <button className="btn small" onClick={save}>Retry save</button></p>
      )}
      {savedNote && <p className="weather-note live-note" role="status">{savedNote}</p>}
      {saveState === 'saving' && <p className="save-indicator save-saving" role="status">Saving…</p>}

      <SpotlightCard>
        <h2>Profile</h2>
        <Field label="Display name">
          <input type="text" value={displayName} autoComplete="name" onChange={(e) => setDisplayName(e.target.value)} />
        </Field>
        <div className="field">
          <span>Language</span>
          <Segmented id="settings-lang" ariaLabel="Language" value={lang} onChange={onLangChange}
            options={[{ value: 'hi', label: 'हिंदी / Hinglish' }, { value: 'en', label: 'English' }]} />
        </div>
        <div className="row between wrap">
          <span><strong>Khayal Contract opt-in</strong><br />
            <small className="muted">Amma ki haan ke bina koi sandesh nahi jaata. She can stop it any time.</small></span>
          <Toggle checked={optedIn} label="Khayal Contract opt-in" onChange={setOptedIn} />
        </div>
      </SpotlightCard>

      <SpotlightCard>
        <h2>Family circle</h2>
        <p className="muted">Escalation order after Amma: first name first, backup last.
          Names and roles only — no phone numbers are stored here.</p>
        {family.map((member, i) => (
          <div className="family-row" key={i}>
            <Field label={i === 0 ? 'Family (first call)' : i === 1 ? 'Backup' : `Member ${i + 1}`}>
              <input type="text" value={member.name} aria-label={`Family member ${i + 1} name`}
                onChange={(e) => setFamily(family.map((f, j) => (j === i ? { ...f, name: e.target.value } : f)))} />
            </Field>
            <Field label="Role">
              <input type="text" value={member.role} aria-label={`Family member ${i + 1} role`}
                onChange={(e) => setFamily(family.map((f, j) => (j === i ? { ...f, role: e.target.value } : f)))} />
            </Field>
            <button className="btn small" aria-label={`Remove ${member.name || 'member'}`}
              onClick={() => setFamily(family.filter((_, j) => j !== i))}><Trash2 size={16} /></button>
          </div>
        ))}
        <div className="row wrap">
          <button className="btn" onClick={() => setFamily([...family, { name: '', role: '' }])}>
            <Plus size={17} /> Add member
          </button>
          <button className="btn primary" disabled={busy === 'save'} onClick={save}>
            {busy === 'save' ? 'Saving…' : 'Save settings'}
          </button>
        </div>
      </SpotlightCard>

      <SpotlightCard>
        <h2>Your data</h2>
        <p>Export everything Khayal stores for you — profile, rooms, history, contract,
          family circle — as a JSON file. Stored in AWS Sydney (ap-southeast-2); see{' '}
          <a href="#/privacy">Privacy</a>.</p>
        <button className="btn" disabled={busy === 'export'}
          onClick={() => void wrap('export', onExport, 'Export downloaded ✓')}>
          <Download size={17} /> {busy === 'export' ? 'Preparing…' : 'Export my data (JSON)'}
        </button>
        <hr className="divider" />
        <h3>Delete account</h3>
        <p className="muted">Permanently deletes your rooms, history, contract and profile
          from the server and signs you out. This cannot be undone.
          Type <strong>DELETE</strong> to confirm.</p>
        <Field label="Type DELETE to confirm">
          <input type="text" value={deleteText} autoComplete="off"
            onChange={(e) => setDeleteText(e.target.value)} placeholder="DELETE" />
        </Field>
        <button className="btn danger" disabled={deleteText !== 'DELETE' || busy === 'delete'}
          onClick={() => void wrap('delete', onDeleteAccount)}>
          <Trash2 size={17} /> {busy === 'delete' ? 'Deleting…' : 'Delete my account'}
        </button>
      </SpotlightCard>
      <p><a href="#/app">← Back to tonight</a></p>
    </div>
  );
}

/* ---------------- misc pages ---------------- */
export function NotFoundPage({ path }: { path: string }) {
  return (
    <div className="page">
      <SpotlightCard className="auth-card">
        <p className="eyebrow"><MoonStar size={16} /> 404</p>
        <h1 className="page-title">Ye kamra nahi mila</h1>
        <p>We could not find <code>{path}</code>. The room you are looking for may have moved.</p>
        <div className="row wrap">
          <a className="btn primary" href="#/">Go home</a>
          <a className="btn" href="#/demo">Try the demo</a>
        </div>
      </SpotlightCard>
    </div>
  );
}

export function LoadingPage({ label = 'Loading your Khayal…' }: { label?: string }) {
  return (
    <div className="page" aria-busy="true">
      <p className="eyebrow"><MoonStar size={16} /> {label}</p>
      <SpotlightCard><Skeleton lines={4} /></SpotlightCard>
      <SpotlightCard><Skeleton lines={3} /></SpotlightCard>
    </div>
  );
}

export function ErrorPage({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="page">
      <SpotlightCard className="auth-card">
        <h1 className="page-title">Kuch gadbad ho gayi</h1>
        <p className="weather-note fallback-note" role="alert">{message}</p>
        <div className="row wrap">
          <button className="btn primary" onClick={onRetry}>Retry</button>
          <a className="btn" href="#/demo">Open the demo instead</a>
        </div>
      </SpotlightCard>
    </div>
  );
}
