import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { motion } from 'motion/react';
import {
  ArrowRight, ChevronDown, Download, Eye, EyeOff, HeartHandshake, LogOut, Menu, MoonStar, X,
  Plus, Trash2, TriangleAlert,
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
import { MenuSheet, NumberTicker, Reveal, Segmented, Skeleton, SpotlightCard, Toggle } from './components.js';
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
      {link('/method', 'How it works')}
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
      <div className="footer-grid">
        <div>
          <p className="footer-brand"><MoonStar size={18} aria-hidden /> Khayal <span className="brand-hi">ख़याल</span></p>
          <p className="muted-light">Door rehkar bhi, Amma ka khayal.</p>
        </div>
        <nav aria-label="Footer">
          <a href="#/demo">Demo</a><a href="#/method">How it works</a>
          <a href="#/privacy">Privacy and terms</a><a href="#/login">Sign in</a>
        </nav>
      </div>
      <p className="muted-light footer-note">
        Khayal estimates room temperature from a weather forecast and a model of the room. It is a
        planning aid for families, not a medical device. If Amma feels unwell, call her or call 112.
        Runs on AWS in Sydney (ap-southeast-2).
      </p>
    </footer>
  );
}

/* ---------------- landing ---------------- */
export function LandingPage({ user, lang, onLangChange }: {
  user: AuthUser | null; lang: Lang; onLangChange: (l: Lang) => void;
}) {
  const decision = useMemo(
    () => decideTonight(demo.room as RoomProfile, demo.weather as NightWeather), []);
  const chosen = decision.chosen;
  const hi = lang === 'hi';
  return (
    <div className="landing">
      <section className="landing-hero">
        <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}>
          <h1>{hi ? 'Kya aaj raat Amma ka kamra garam rahega?' : 'Will Amma\'s room be warm enough tonight?'}</h1>
          <p className="lede">
            {hi
              ? 'Khayal har shaam 6 baje Amma ke kamre ka hisaab lagata hai: raat mein bistar ke paas kitni thand hogi. Zyada thand ho to family ko ek aasaan kaam batata hai, aur Amma ko Hindi mein ek chhota sa sandesh jaata hai.'
              : 'Every evening at 6pm, Khayal works out how cold it will get at Amma\'s bed overnight. If it will be too cold, the family gets one simple fix to do before bedtime, and Amma gets a short message in Hindi that she answers with a tap.'}
          </p>
          <div className="hero-ctas">
            <a className="btn primary big-cta" href="#/demo">{hi ? 'Demo dekhiye' : 'See the demo'} <ArrowRight size={18} aria-hidden /></a>
            {user
              ? <a className="btn big-cta ghost-cta" href="#/app">{hi ? 'Apna app kholiye' : 'Open your app'}</a>
              : <a className="btn big-cta ghost-cta" href="#/signup">{hi ? 'Account banaiye' : 'Create an account'}</a>}
          </div>
          <div className="hero-lang">
            <Segmented id="landing-lang" ariaLabel="Language" value={lang} onChange={onLangChange}
              options={[{ value: 'hi', label: 'हिंदी' }, { value: 'en', label: 'English' }]} />
          </div>
        </motion.div>

        <motion.aside className="verdict-card" aria-label="Example evening"
          initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.55, delay: 0.12, ease: [0.22, 1, 0.36, 1] }}>
          <div className="verdict-card-top">
            <span className="risk risk-red">{hi ? 'Laal: aaj kuch karna hoga' : 'Red: act tonight'}</span>
            <span className="verdict-card-when">Lucknow · 19 Dec 2025</span>
          </div>
          <p className="verdict-temp">
            <NumberTicker value={decision.baseline.minBed.p50} suffix="°C" />
            <span>{hi ? 'bistar ke paas, sabse thande samay' : 'at the bed, at the coldest hour'}
              <small>{hi ? 'sambhavit daayra' : 'likely range'} {decision.baseline.minBed.p10}–{decision.baseline.minBed.p90}°C</small>
            </span>
          </p>
          {chosen && (
            <div className="verdict-fix">
              <p className="verdict-fix-label">{hi ? 'Aaj raat ka kaam' : 'Tonight\'s fix'}</p>
              <p className="verdict-fix-title">{hi ? chosen.titleHi : chosen.titleEn}</p>
              <p className="verdict-fix-meta">₹{chosen.oneTimeCostInr} · +{chosen.improvementC}°C {hi ? 'garam' : 'warmer'}</p>
            </div>
          )}
          <a className="text-link" href="#/demo">{hi ? 'Poori raat dekhiye' : 'Walk through this night'} <ArrowRight size={16} aria-hidden /></a>
        </motion.aside>
      </section>

      <Reveal>
        <section className="why" aria-labelledby="why-heading">
          <h2 id="why-heading" className="section-title">{hi ? 'Ek kamra hi kyun' : 'Why one room'}</h2>
          <p className="section-lede">
            {hi
              ? 'Mausam app shehar ka taapmaan batata hai. Amma ke bistar ke paas, uttar wali khidki ke bagal mein, kitni thand hogi, yeh koi nahi batata.'
              : 'A weather app tells you it will be 9°C in the city. It can\'t tell you it will be 12°C at Amma\'s bed, next to a north window that doesn\'t quite shut, or that ₹150 of foam tape would fix most of it.'}
          </p>
          <div className="evidence-grid">
            <div className="evidence">
              <strong className="evidence-num">18°C</strong>
              <p>{hi ? 'WHO ke hisaab se sardi mein ghar kam se kam itna garam hona chahiye. Buzurgon ke liye isse zyada.' : 'is the minimum indoor temperature WHO recommends for cold seasons, and it says older people may need more.'}{' '}
                <a href="https://www.ncbi.nlm.nih.gov/books/NBK535294/" target="_blank" rel="noreferrer">WHO, 2018</a></p>
            </div>
            <div className="evidence">
              <strong className="evidence-num">~800</strong>
              <p>{hi ? 'log har saal Bharat mein thand se marte hain (NCRB, 2013 se 2022 ka ausat). Asli sankhya isse zyada maani jaati hai.' : 'deaths a year in India are recorded as exposure to cold (NCRB average, 2013 to 2022). Researchers say the real number is higher.'}{' '}
                <a href="https://thewire.in/environment/over-800-died-every-year-average-exposure-to-the-cold" target="_blank" rel="noreferrer">The Wire</a></p>
            </div>
            <div className="evidence">
              <strong className="evidence-num">{hi ? 'Halki thand' : 'Mild cold'}</strong>
              <p>{hi ? 'sheet lehar se zyada jaanein leti hai. 11 se 13°C wali raat par koi alert nahi aata.' : 'causes more temperature-related deaths in India than cold waves do. An 11 to 13°C night never triggers an alert.'}{' '}
                <a href="https://india.mongabay.com/2019/02/mildly-cold-weather-more-devastating-than-extreme-temperatures-finds-study/" target="_blank" rel="noreferrer">Mongabay India</a></p>
            </div>
          </div>
        </section>
      </Reveal>

      <Reveal>
        <section aria-labelledby="how-heading">
          <h2 id="how-heading" className="section-title">{hi ? 'Kaise chalta hai' : 'How it works'}</h2>
          <ol className="steps">
            <li className="step">
              <span className="step-num" aria-hidden>1</span>
              <div>
                <h3>{hi ? 'Kamre ki jaankari, ek baar' : 'Describe the room once'}</h3>
                <p>{hi ? 'Paanch sawaal: kamra kitna bada hai, khidki kis taraf hai, hawa aati hai ya nahi, heater, aur razai. Camera ya sensor nahi chahiye.' : 'Five questions about size, which way the window faces, draughts, the heater and bedding. No camera, no sensors, and Amma doesn\'t have to install anything.'}</p>
              </div>
            </li>
            <li className="step">
              <span className="step-num" aria-hidden>2</span>
              <div>
                <h3>{hi ? 'Har shaam 6 baje' : 'Every evening at 6pm'}</h3>
                <p>{hi ? 'Khayal us shehar ka forecast leta hai aur raat ko 120 baar chala kar dekhta hai. Thand zyada ho to sabse sasta kaam chunta hai jo lagbhag har baar madad kare. Theek raat par kuch nahi bhejta.' : 'Khayal pulls the forecast for Amma\'s city and runs the night 120 times with small changes to the weather and the room. If it will be too cold, it picks the cheapest fix that helps in nearly every run. On a fine night it sends nothing.'}</p>
              </div>
            </li>
            <li className="step">
              <span className="step-num" aria-hidden>3</span>
              <div>
                <h3>{hi ? 'Amma jawab deti hain, Khayal seekhta hai' : 'Amma answers, Khayal learns'}</h3>
                <p>{hi ? 'Amma Hindi mein sandesh sunti hain aur ek button dabati hain. Subah family batati hai raat kaisi rahi, aur agle din ka hisaab usi kamre ke hisaab se sudhar jaata hai.' : 'Amma hears the message in Hindi and taps one of three buttons. In the morning the family says how the night felt, or enters a thermometer reading, and the next estimate for that room gets better.'}</p>
              </div>
            </li>
          </ol>
        </section>
      </Reveal>

      <Reveal>
        <section className="card faq-card" aria-labelledby="faq-heading">
          <h2 id="faq-heading">{hi ? 'Aksar poochhe jaane wale sawaal' : 'Questions families ask'}</h2>
          <div className="faq">
            {(hi ? [
              ['Kya Amma ko app chahiye?', 'Nahi. Family ek link bhejti hai. Use kholne par aaj raat ka sandesh aur teen bade button dikhte hain. Na password, na app.'],
              ['Kya yeh doctor ki salah hai?', 'Nahi. Khayal sirf kamre ke taapmaan ka andaaza lagata hai. Tabiyat ki chinta ho to Amma ko phone kijiye ya 112 par.'],
              ['Kitna kharcha hai?', 'Khayal ki salah sabse sasti hoti hai jo kaam kare. Is demo raat ka kaam ₹150 ka hai.'],
              ['Kya data rakha jaata hai?', 'Sirf jo aap batate hain: email, kamre ki jaankari, subah ke jawab. Location ya camera kabhi nahi. Settings se sab download ya delete kar sakte hain.'],
            ] : [
              ['Does Amma need an app?', 'No. The family sends her one link. It opens to tonight\'s message and three large buttons. There is no password and nothing to install.'],
              ['Is this medical advice?', 'No. Khayal estimates room temperature. If you\'re worried about Amma\'s health, call her or call 112.'],
              ['What does it cost to act on?', 'Khayal always suggests the cheapest fix that works for that night. In the demo night, that\'s ₹150 of foam tape.'],
              ['What do you store?', 'Your email, the room details you enter, and the morning check-ins. Never location, camera or contacts. You can download or delete everything from Settings.'],
            ]).map(([q, a]) => (
              <details key={q}><summary>{q}<ChevronDown size={18} aria-hidden className="faq-chevron" /></summary><p>{a}</p></details>
            ))}
          </div>
        </section>
      </Reveal>

      <Reveal>
        <section className="cta-band">
          <h2>{hi ? 'Aaj raat ka hisaab dekhiye' : 'See what tonight looks like'}</h2>
          <p>{hi ? 'Demo mein sign-in nahi chahiye.' : 'The demo needs no sign-in.'}</p>
          <div className="hero-ctas center-ctas">
            <a className="btn primary big-cta" href="#/demo">{hi ? 'Demo kholiye' : 'Open the demo'}</a>
            {!user && <a className="btn big-cta ghost-cta" href="#/signup">{hi ? 'Account banaiye' : 'Create an account'}</a>}
          </div>
        </section>
      </Reveal>
    </div>
  );
}

/* ---------------- method ---------------- */
export function MethodPage() {
  return (
    <div className="page prose-page">
      <h1 className="page-title">How Khayal works out tonight</h1>
      <p className="lede">
        Khayal has never been inside Amma's room, so it estimates. This page explains how the
        estimate is made, how the fix is chosen, and when anyone gets a message.
      </p>
      <Reveal>
        <section className="card">
          <h2>The room model</h2>
          <p>Each room is modelled as one space that loses heat through its walls, window and roof,
            and through cold air leaking in. It gains heat from the heater, from sunlight through the
            window (more for south-facing glass in winter), and from the person sleeping in it. Because
            a bed near a draughty window is colder than the middle of the room, Khayal reports the
            temperature at the bed.</p>
          <p>The night is simulated 120 times with small changes to the forecast and to how leaky the
            room is. The chart shows the range those runs cover. Khayal uses the middle of that range
            for decisions and shows the rest so nobody mistakes it for an exact reading.</p>
        </section>
      </Reveal>
      <Reveal>
        <section className="card">
          <h2>How the fix is chosen</h2>
          <p>Khayal only suggests fixes from a short fixed list: sealing the window gap, blocking the
            gap under the door, moving the bed, a thick curtain, a timer for the heater during the
            coldest hours, an extra blanket, or a hot-water bottle. Each one is tested against the same
            120 runs. A fix qualifies only if it warms the bed in at least 80% of them, and the cheapest
            useful one wins.</p>
          <p>Some advice is never given, whatever the numbers say: an angithi or coal fire indoors, a
            gas heater in a closed room, or a heater left on all night. These rules are in the code and
            covered by tests.</p>
        </section>
      </Reveal>
      <Reveal>
        <section className="card">
          <h2>Who gets told, and when</h2>
          <ul>
            <li>Green night (16°C or warmer at the bed): nobody is messaged.</li>
            <li>Amber night (13 to 16°C): the tip appears in the family app only.</li>
            <li>Red night (below 13°C): the family approves the fix, then Amma gets one message.</li>
            <li>Amma is only contacted if she has said yes. She can turn it off at any time.</li>
            <li>Once the family has approved the same fix twice, Amma gets it directly next time and
              the family isn't disturbed.</li>
          </ul>
          <p>Between 10pm and 7am only a red night, or Amma tapping "thand lag rahi hai", reaches the family.</p>
        </section>
      </Reveal>
      <Reveal>
        <section className="card">
          <h2>Where the numbers come from</h2>
          <p>Forecasts come from Open-Meteo for the room's city, for 6pm to 8am India time. If the
            forecast is more than 12 hours old, or the 120 runs disagree by more than 6°C, Khayal gives no
            advice that night and says why. The demo replays a real night: Lucknow on 19 December 2025,
            from the Open-Meteo historical archive.</p>
          <p>Every message is written from fixed Hindi phrasing that uses the numbers the model produced.
            Amazon Bedrock rewording is blocked on this new AWS account (NOT_AUTHORIZED), so messages
            use labelled template phrasing. The checker that guards any rewording is in place and tested:
            it compares every temperature, price and suggested action against the model's output.</p>
        </section>
      </Reveal>
      <Reveal>
        <section className="card" id="what-is-real">
          <h2>What is real here</h2>
          <ul>
            <li>The demo weather is real: hourly temperatures recorded in Lucknow on the night of
              19 December 2025 (Open-Meteo historical archive).</li>
            <li>The demo room is a sample, a top-floor bedroom with a draughty north window. It is not
              a real person's room.</li>
            <li>"Live tonight" uses the real Open-Meteo forecast for the room's city.</li>
            <li>Amma's voice message is real Amazon Polly audio (Kajal, Hindi), generated on AWS.</li>
            <li>Amazon Bedrock rewording is blocked on this new AWS account (NOT_AUTHORIZED), so messages
              use labelled template phrasing. The checker that guards any rewording is in place and tested.</li>
            <li>There has been no pilot in a real room yet. The room model uses typical building values
              and adjusts from morning feedback.</li>
            <li>Khayal is a planning aid, not a medical device.</li>
          </ul>
        </section>
      </Reveal>
      <Reveal>
        <section className="card">
          <h2>Getting more accurate</h2>
          <p>Each morning the family can say how the night felt, or type in a thermometer reading from
            next to the bed. Khayal adjusts how quickly it thinks that room loses heat, by a small amount
            each time, so one unusual night can't throw it off. A ₹200 digital thermometer is the fastest
            way to make the estimate match the room.</p>
          <p>The 13°C and 16°C lines are planning thresholds below the WHO's 18°C guideline. They are
            not a diagnosis.</p>
          <div className="row wrap">
            <a className="btn primary" href="#/demo">Open the demo</a>
            <a className="btn" href="#/privacy">Privacy and terms</a>
          </div>
        </section>
      </Reveal>
    </div>
  );
}

/* ---------------- privacy ---------------- */
export function PrivacyPage() {
  return (
    <div className="page prose-page">
      <h1 className="page-title">Privacy and terms</h1>
      <p className="lede">The family sees how warm the room is. Nothing else about Amma's day.</p>
      <Reveal>
        <section className="card">
          <h2>What Khayal stores</h2>
          <ul>
            <li>Your email, display name and language, for sign-in (Amazon Cognito).</li>
            <li>The room details you enter, including the city and the name you use for your parent.</li>
            <li>Morning check-ins, approvals, Amma's opt-in and the family members you add.</li>
            <li>For Amma's link, a random code per room. The page it opens shows tonight's message and
              nothing else. Her taps are saved with the time so the family can see them. Revoking the link,
              deleting the room or deleting your account switches it off.</li>
          </ul>
          <h2>What Khayal never collects</h2>
          <p>Location, camera, microphone recordings or contacts. Weather is looked up for the city
            you choose, not for your phone's position.</p>
          <h2>Where it's kept</h2>
          <p>On AWS in Sydney (ap-southeast-2). Voice files are deleted after 30 days. The public demo
            keeps its state in your browser and doesn't send it anywhere.</p>
          <h2>Your controls</h2>
          <p>Settings has an export of everything as a JSON file, and a delete button that removes your
            rooms, history and account. Deleting can't be undone.</p>
        </section>
      </Reveal>
      <Reveal>
        <section className="card">
          <h2>Terms</h2>
          <p>Khayal gives planning estimates. It isn't a thermometer, a medical device or an emergency
            service, and an estimate can be wrong. If you're unsure, call Amma. Never use coal, wood or
            gas heating in a closed room, and don't leave a heater on all night.</p>
          <a className="btn primary" href="#/demo">Open the demo</a>
        </section>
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
    login: ['Welcome back', "Sign in to see tonight's estimate for Amma's room."],
    signup: ['Create your account', 'Describe the room once. Khayal checks it every evening.'],
    forgot: ['Reset your password', 'We will email you a 6-digit code.'],
  } as const;

  const run = async (fn: () => Promise<void>) => {
    setBusy(true); setFormError(null); setInfo(null);
    try { await fn(); }
    catch (err) {
      const e = err as AuthError;
      if (e.code === 'UserNotConfirmedException') {
        setStage('verify');
        setInfo('Your email is not verified yet. Enter the 6-digit code we sent you, or send a new one below.');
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
          Names and roles only. No phone numbers are stored.</p>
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
        <p>Download everything Khayal stores for you as a JSON file. Stored in AWS Sydney (ap-southeast-2); see{' '}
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
      <p className="loading-label">{label}</p>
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
