import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import {
  BedDouble, CalendarRange, Check, ChevronLeft, ChevronRight, Compass, Flame,
  HeartHandshake, History as HistoryIcon, Home, MoonStar, Pause, PhoneCall,
  Play, RotateCcw, ScrollText, Share2, ShieldCheck, Thermometer, Users,
  Volume2, Wind, FlaskConical, Link2, Smartphone, Lock, Thermometer as ThermoIcon,
} from 'lucide-react';
import demo from '../../contracts/demo-room.json';
import {
  CITIES, CONTRACT_APPROVALS_NEEDED, calibrateFromFeedback, calibrateFromMeasurement, coordsForRoom,
  decideTonight, ensembleNight, planContact,
  type BedPosition, type Decision, type Direction, type DraughtLevel,
  type MorningFeedback, type NightWeather, type RoomProfile,
} from '../../engine/src/index.js';
import { DEMO_REPLY_KEY, readDemoReply, type AmmaReplyId } from './Amma.js';
import type { AmmaReplyRecord } from './api.js';
import {
  DEMO_CITY, fetchLiveOutlook, fetchLiveWeather, nightWindowLabel,
  simulatedOutlook, type OutlookNight,
} from './weather.js';
import {
  API_BASE, DEFAULT_CONTRACT, DEFAULT_FAMILY, SEED_HISTORY, STR, fetchApiDecision,
  historyAccuracy, loadJSON, measuredError, saveJSON, shareText,
  type ApiMessage, type ApiVoice, type ContractState, type FamilyMember, type HistoryEntry, type Lang,
} from './lib.js';
import { scrollToId } from './router.js';
import { LiveDemoNext, NumberTicker, Reveal, SectionNav, Segmented, Skeleton, SpotlightCard, Tabs, ToastStack, Toggle, type Toast } from './components.js';

export const demoRoom = demo.room as RoomProfile;
export const demoWeather = demo.weather as NightWeather;
/** Seven real past nights (Lucknow, 19-25 Dec 2025, Open-Meteo archive) for the demo outlook. */
export function recordedOutlook(): OutlookNight[] {
  const week = (demo as unknown as { recordedWeek: { source: string; nights: { date: string; hourlyOutdoorC: number[] }[] } }).recordedWeek;
  return week.nights.map((n, i) => ({
    label: `${i === 0 ? 'Demo · ' : ''}${new Date(`${n.date}T00:00:00Z`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })}`,
    weather: { source: week.source, fetchedAt: `${n.date}T18:00:00+05:30`, recorded: true, simulated: false, hourlyOutdoorC: n.hourlyOutdoorC },
  }));
}
const REPLY_LABEL: Record<string, string> = {
  'kar-diya': 'Kar diya ✓', 'nahi-ho-paya': 'Nahi ho paya', 'thand-lag-rahi-hai': 'Thand lag rahi hai',
};
const REPLY_ID: Record<string, AmmaReplyId> = {
  'Kar diya ✓': 'kar-diya', 'Nahi ho paya': 'nahi-ho-paya', 'Thand lag rahi hai': 'thand-lag-rahi-hai',
};
const SOURCE_LABEL: Record<string, string> = {
  bedrock: 'Worded by Amazon Bedrock (Nova Lite), verified',
  'mock-llm': 'Worded by the local mock model (not Bedrock), verified',
  'template-fallback': 'Fixed template (labelled fallback)',
};
const PATCH = ['#b23a48', '#e07a3f', '#e9b44c', '#5b7553', '#38618c', '#7d4a6e', '#c96f4a', '#4a7d7a'];

type WeatherMode = 'demo' | 'live';
type LiveStatus = 'idle' | 'loading' | 'live' | 'fallback';
type ApiStatus = 'local' | 'loading' | 'aws' | 'fallback';

function formatFetchedAt(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-IN', {
    day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata',
  }) + ' IST';
}
function todayIST(): string {
  return new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
}
function tempColor(c: number): string {
  const stops: [number, [number, number, number]][] = [
    [8, [30, 42, 82]], [13, [74, 92, 128]], [16, [201, 122, 63]], [20, [240, 198, 138]],
  ];
  const clamped = Math.max(8, Math.min(20, c));
  for (let i = 1; i < stops.length; i++) {
    if (clamped <= stops[i][0]) {
      const [t0, c0] = stops[i - 1]; const [t1, c1] = stops[i];
      const f = (clamped - t0) / (t1 - t0);
      return `rgb(${c0.map((v, j) => Math.round(v + (c1[j] - v) * f)).join(',')})`;
    }
  }
  return 'rgb(240,198,138)';
}
const riskLabel = (r: string) => (r === 'red' ? 'RED · thand ka khatra' : r === 'amber' ? 'AMBER · dhyaan dein' : 'GREEN · theek hai');

/* ---------------- chart ---------------- */
function Chart({ decision, applied, timeIdx }: { decision: Decision; applied: boolean; timeIdx: number }) {
  const W = 680, H = 260, pad = 38;
  const minT = 4, maxT = 22;
  const x = (i: number) => pad + (i / 14) * (W - pad * 2);
  const y = (t: number) => H - pad - ((t - minT) / (maxT - minT)) * (H - pad * 2);
  const band = decision.baseline.band;
  const bandPath =
    band.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(i)},${y(p.p90)}`).join(' ') +
    [...band].reverse().map((p, i) => `L${x(14 - i)},${y(p.p10)}`).join(' ') + ' Z';
  const line = (pts: { p50: number }[]) => pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(i)},${y(p.p50)}`).join(' ');
  const active = applied && decision.chosenEnsemble ? decision.chosenEnsemble.band : band;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="chart" role="img" aria-label="Tonight's temperature at the bed, with uncertainty band">
      <rect x={pad} y={y(13)} width={W - pad * 2} height={y(minT) - y(13)} className="cold-zone" />
      {[8, 13, 16, 20].map((t) => (
        <g key={t}>
          <line x1={pad} x2={W - pad} y1={y(t)} y2={y(t)} className={t === 13 || t === 16 ? 'threshold' : 'grid'} />
          <text x={6} y={y(t) + 4} className="axis">{t}°</text>
        </g>
      ))}
      <text x={W - pad - 118} y={y(16) - 6} className="axis">16° comfortable</text>
      <text x={W - pad - 96} y={y(13) - 6} className="axis">13° too cold</text>
      <motion.path d={bandPath} className="band" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.8 }} />
      <motion.path d={line(band)} className="line-base" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 1.1, ease: 'easeOut' }} />
      <AnimatePresence>
        {applied && decision.chosenEnsemble && (
          <motion.path key="fix" d={line(decision.chosenEnsemble.band)} className="line-fix"
            initial={{ pathLength: 0, opacity: 0 }} animate={{ pathLength: 1, opacity: 1 }} exit={{ opacity: 0 }}
            transition={{ duration: 0.9, ease: 'easeOut' }} />
        )}
      </AnimatePresence>
      <line x1={x(timeIdx)} x2={x(timeIdx)} y1={pad - 10} y2={H - pad} className="cursor" />
      <motion.circle cx={x(timeIdx)} cy={y(active[timeIdx].p50)} r={6.5} className="dot"
        animate={{ cx: x(timeIdx), cy: y(active[timeIdx].p50) }} transition={{ type: 'spring', stiffness: 160, damping: 20 }} />
      {band.map((p, i) => i % 2 === 0 && (
        <text key={p.label} x={x(i) - 12} y={H - 12} className="axis">{p.label}</text>
      ))}
    </svg>
  );
}

/* ---------------- room scene ---------------- */
function RoomScene({ bedC, label, draught, sealed, heaterOn }: {
  bedC: number; label: string; draught: DraughtLevel; sealed: boolean; heaterOn: boolean;
}) {
  const quilt = Array.from({ length: 24 }, (_, i) => PATCH[i % PATCH.length]);
  return (
    <svg viewBox="0 0 640 360" className="room" role="img" aria-label={`Amma's room at ${label}, ${bedC} degrees at the bed`}>
      <rect width="640" height="360" fill={tempColor(bedC)} className="room-wall" />
      {[[300, 44], [356, 78], [428, 38], [486, 86], [262, 96]].map(([cx, cy]) => (
        <circle key={cx} cx={cx} cy={cy} r="2.4" fill="#f7efdd" opacity="0.75" />
      ))}
      <circle cx="566" cy="52" r="24" fill="#f4ead2" opacity="0.95" />
      <circle cx="555" cy="45" r="20" fill={tempColor(bedC)} className="room-wall" />
      <rect x="52" y="52" width="150" height="190" rx="6" fill="#141f38" stroke="#f0e2c8" strokeWidth="8" />
      <line x1="127" y1="52" x2="127" y2="242" stroke="#f0e2c8" strokeWidth="6" />
      <line x1="52" y1="147" x2="202" y2="147" stroke="#f0e2c8" strokeWidth="6" />
      {draught !== 'low' && !sealed && [86, 128, 170, 212].map((yy, i) => (
        <path key={yy} d={`M202 ${yy} q 46 ${i % 2 ? 14 : -14} 92 0`} className="draught-line" style={{ animationDelay: `${i * 0.35}s` }} />
      ))}
      {sealed && <rect x="196" y="46" width="12" height="202" fill="#e9b44c" rx="5" />}
      <g>
        <line x1="392" y1="0" x2="392" y2="46" stroke="#2b2118" strokeWidth="3" opacity="0.55" />
        <circle cx="392" cy="58" r="26" fill="#ffca7a" opacity="0.35" className="bulb-halo" />
        <circle cx="392" cy="58" r="11" fill="#ffd9a0" />
      </g>
      <g>
        <rect x="470" y="252" width="74" height="66" rx="8" fill="#33261f" />
        {[0, 1, 2].map((i) => (
          <rect key={i} x={482 + i * 20} y="264" width="10" height="42" rx="5"
            fill={heaterOn ? '#ff9a3c' : '#5a4a42'} className={heaterOn ? 'heater-glow' : ''} />
        ))}
        <text x="462" y="338" className="scene-label">heater {heaterOn ? 'on' : 'off'}</text>
      </g>
      <rect x="0" y="312" width="640" height="48" fill="#241a2e" opacity="0.45" />
      <rect x="120" y="286" width="330" height="26" rx="6" fill="#6b4a35" />
      <rect x="120" y="252" width="330" height="40" rx="14" fill="#e8dcc4" />
      {quilt.map((c, i) => (
        <rect key={i} x={196 + (i % 8) * 32} y={246 + Math.floor(i / 8) * 16} width="30" height="15" rx="3" fill={c} opacity="0.94" />
      ))}
      <ellipse cx="164" cy="252" rx="34" ry="16" fill="#f7efdd" />
      <circle cx="164" cy="238" r="17" fill="#c98d64" />
      <path d="M147 236 a17 17 0 0 1 34 0 z" fill="#e8e2d4" />
      <text x="36" y="338" className="scene-label">{label} · bistar ke paas {bedC}°C</text>
    </svg>
  );
}

/* ---------------- profiler steps ---------------- */
interface ProfilerDraft { size: string; direction: Direction; draught: DraughtLevel; heater: string; bedding: string }
const PROFILER_STEPS: { key: keyof ProfilerDraft; titleHi: string; titleEn: string; icon: 'home' | 'compass' | 'wind' | 'flame' | 'bed';
  options: { value: string; hi: string; en: string; note: string }[] }[] = [
  { key: 'size', titleHi: 'Kamra kitna bada hai?', titleEn: 'How big is the room?', icon: 'home', options: [
    { value: 'small', hi: 'Chhota', en: 'Small', note: '~3 × 2.7 m' },
    { value: 'medium', hi: 'Beech ka', en: 'Medium', note: '~3.6 × 3 m' },
    { value: 'large', hi: 'Bada', en: 'Large', note: '~4.5 × 3.6 m' } ] },
  { key: 'direction', titleHi: 'Khidki kis disha mein khulti hai?', titleEn: 'Which way does the window face?', icon: 'compass', options: [
    { value: 'N', hi: 'Uttar (N)', en: 'North', note: 'sardi mein dhoop kam' },
    { value: 'E', hi: 'Poorab (E)', en: 'East', note: 'subah ki dhoop' },
    { value: 'S', hi: 'Dakshin (S)', en: 'South', note: 'din bhar dhoop' },
    { value: 'W', hi: 'Pashchim (W)', en: 'West', note: 'shaam ki dhoop' } ] },
  { key: 'draught', titleHi: 'Khidki/darwaze se hawa aati hai?', titleEn: 'Does cold air leak in?', icon: 'wind', options: [
    { value: 'low', hi: 'Nahi ke barabar', en: 'Hardly', note: 'band kamra' },
    { value: 'medium', hi: 'Thodi si', en: 'A little', note: 'kabhi mehsoos hoti hai' },
    { value: 'high', hi: 'Bahut zyada', en: 'A lot', note: 'parda hilta hai' } ] },
  { key: 'heater', titleHi: 'Heater hai kamre mein?', titleEn: 'Is there a heater?', icon: 'flame', options: [
    { value: 'none', hi: 'Nahi hai', en: 'None', note: 'sirf razai' },
    { value: 'electric', hi: 'Electric heater', en: 'Electric', note: 'raat 9–11 baje' },
    { value: 'oil', hi: 'Oil radiator', en: 'Oil radiator', note: 'raat 9–12 baje, dheere garam' } ] },
  { key: 'bedding', titleHi: 'Razai kaisi hai?', titleEn: 'How warm is the bedding?', icon: 'bed', options: [
    { value: 'light', hi: 'Halki', en: 'Light', note: 'ek patli razai' },
    { value: 'warm', hi: 'Garam razai', en: 'Warm quilt', note: 'bhaari razai' },
    { value: 'very-warm', hi: 'Bahut garam', en: 'Very warm', note: 'razai + kambal' } ] },
];

export type SaveState = 'idle' | 'saving' | 'saved' | 'error';
export interface ConsoleProps {
  mode: 'demo' | 'app';
  lang: Lang;
  onLangChange: (lang: Lang) => void;
  initialRoom?: RoomProfile;
  initialHistory?: HistoryEntry[];
  initialContract?: ContractState;
  family?: FamilyMember[];
  /** First-room onboarding: profiler open, room not saved until finished. */
  onboarding?: boolean;
  saveState?: SaveState;
  onRetrySave?: () => void;
  headerExtra?: ReactNode;
  /** Persistence callbacks. Demo: localStorage. App: authorized API. May throw/reject. */
  onRoomChange?: (room: RoomProfile) => void | Promise<void>;
  onHistoryEntry?: (entry: HistoryEntry, calibratedRoom: RoomProfile) => void | Promise<void>;
  onContractChange?: (contract: ContractState) => void | Promise<void>;
  /** App mode: resolves a fresh Cognito id token for POST /me/simulate. */
  getIdTokenFn?: () => Promise<string>;
  onSessionExpired?: () => void;
  /** App mode: Amma's link token for this room (null = not created yet). */
  ammaToken?: string | null;
  ammaReplies?: AmmaReplyRecord[];
  onCreateAmmaLink?: () => Promise<void>;
  onRevokeAmmaLink?: () => Promise<void>;
  onRefreshReplies?: () => Promise<void>;
}

export default function Console(props: ConsoleProps) {
  const { mode, lang, onboarding = false } = props;
  const isDemo = mode === 'demo';
  const family = props.family?.length ? props.family : DEFAULT_FAMILY;
  const t = STR[lang];
  const setLang = props.onLangChange;
  const [room, setRoom] = useState<RoomProfile>(() =>
    props.initialRoom ?? (isDemo ? loadJSON<RoomProfile>('room', demoRoom) : demoRoom));
  const [timeIdx, setTimeIdx] = useState(9);
  const [playing, setPlaying] = useState(false);
  const [applied, setApplied] = useState(false);
  const [approvedKey, setApprovedKey] = useState<string | null>(null);
  const [ammaReply, setAmmaReply] = useState<string | null>(null);
  const [calibrationNote, setCalibrationNote] = useState<string | null>(null);
  const [weatherMode, setWeatherMode] = useState<WeatherMode>('demo');
  const [weather, setWeather] = useState<NightWeather>(demoWeather);
  const [liveStatus, setLiveStatus] = useState<LiveStatus>('idle');
  const [liveError, setLiveError] = useState<string | null>(null);
  const [liveWindow, setLiveWindow] = useState<string | null>(null);
  const [outlook, setOutlook] = useState<OutlookNight[]>(() => recordedOutlook());
  const [outlookLive, setOutlookLive] = useState(false);
  const [history, setHistory] = useState<HistoryEntry[]>(() =>
    props.initialHistory ?? (isDemo ? loadJSON<HistoryEntry[]>('history', SEED_HISTORY) : []));
  const [contract, setContract] = useState<ContractState>(() =>
    props.initialContract ?? (isDemo ? loadJSON<ContractState>('contract', DEFAULT_CONTRACT) : DEFAULT_CONTRACT));
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [apiStatus, setApiStatus] = useState<ApiStatus>(API_BASE ? 'loading' : 'local');
  const [apiDecision, setApiDecision] = useState<Decision | null>(null);
  const [apiMessage, setApiMessage] = useState<string | null>(null);
  const [apiMsgMeta, setApiMsgMeta] = useState<ApiMessage | null>(null);
  const [apiVoice, setApiVoice] = useState<ApiVoice | null>(null);
  const [measured, setMeasured] = useState('');
  const [apiError, setApiError] = useState<string | null>(null);
  const [profilerOpen, setProfilerOpen] = useState(onboarding);
  const [profStep, setProfStep] = useState(0);
  const [draft, setDraft] = useState<ProfilerDraft>({ size: 'medium', direction: 'N', draught: 'high', heater: 'electric', bedding: 'warm' });
  const [sandbox, setSandbox] = useState({ offset: 0, draughtScale: 1, heaterHours: 2 });
  const timer = useRef<number | null>(null);
  const toastId = useRef(0);

  const toast = useCallback((text: string, kind: Toast['kind'] = 'ok', retry?: () => void) => {
    const id = ++toastId.current;
    setToasts((prev) => [...prev.slice(-2), { id, text, kind, action: retry ? { label: 'Retry', onClick: retry } : undefined }]);
    setTimeout(() => setToasts((prev) => prev.filter((x) => x.id !== id)), retry ? 9000 : 4200);
  }, []);
  /** Run a persistence callback; surface failures as a toast with retry. */
  const persist = useCallback((fn: (() => void | Promise<void>) | undefined, failText: string) => {
    if (!fn) return;
    Promise.resolve().then(fn).catch(() => toast(failText, 'warn', () => persist(fn, failText)));
  }, [toast]);
  const updateRoom = useCallback((next: RoomProfile) => {
    setRoom(next);
    persist(() => props.onRoomChange?.(next), lang === 'hi' ? 'Room save nahi ho paya' : 'Could not save the room');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [persist, lang]);

  useEffect(() => { document.documentElement.lang = lang === 'hi' ? 'hi' : 'en'; }, [lang]);
  useEffect(() => { if (isDemo) saveJSON('room', room); }, [room, isDemo]);
  useEffect(() => { if (isDemo) saveJSON('history', history); }, [history, isDemo]);
  useEffect(() => { if (isDemo) saveJSON('contract', contract); }, [contract, isDemo]);

  const liveCity = coordsForRoom(room) ?? DEMO_CITY;
  const localDecision = useMemo(() => decideTonight(room, weather), [room, weather]);
  const decision = apiStatus === 'aws' && apiDecision ? apiDecision : localDecision;
  const decisionKey = `${decision.chosen?.id ?? 'none'}|${weather.source}|${room.id}|${decision.baseline.minBed.p50}`;
  const approved = approvedKey === decisionKey;
  const contact = planContact(decision, { ammaOptedIn: contract.optedIn, approvalsByFix: contract.approvalsByFix });
  const fixApprovals = decision.chosen ? contract.approvalsByFix?.[decision.chosen.id] ?? 0 : 0;

  /* Amma's replies: demo = same-browser storage event from #/amma/demo; app = server records. */
  useEffect(() => {
    if (!isDemo) return;
    const apply = () => { const r = readDemoReply(); if (r) setAmmaReply(REPLY_LABEL[r.reply] ?? null); };
    apply();
    const onStorage = (e: StorageEvent) => { if (e.key?.endsWith(DEMO_REPLY_KEY)) apply(); };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [isDemo]);
  const latestServerReply = props.ammaReplies?.find((r) => r.roomId === room.id) ?? null;
  useEffect(() => {
    if (!isDemo && latestServerReply) setAmmaReply(REPLY_LABEL[latestServerReply.reply] ?? null);
  }, [isDemo, latestServerReply?.at]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (isDemo || !props.ammaToken || !props.onRefreshReplies) return;
    const id = window.setInterval(() => { if (document.visibilityState === 'visible') void props.onRefreshReplies?.(); }, 20000);
    return () => clearInterval(id);
  }, [isDemo, props.ammaToken]); // eslint-disable-line react-hooks/exhaustive-deps
  const ammaUrl = props.ammaToken ? `${window.location.origin}${window.location.pathname}#/amma/${props.ammaToken}` : null;
  const openDemoAmma = () => {
    window.open(`${window.location.pathname}#/amma/demo`, 'khayal-amma', 'width=430,height=860');
  };

  /* AWS simulate endpoint — demo: POST /simulate, app: POST /me/simulate (authorized).
     Labelled, graceful local-engine fallback; 401 in app mode means session expiry. */
  useEffect(() => {
    if (!API_BASE) return;
    let cancelled = false;
    setApiStatus('loading');
    (async () => {
      const idToken = !isDemo && props.getIdTokenFn ? await props.getIdTokenFn() : undefined;
      return fetchApiDecision(room, weather, {
        idToken,
        contract: { ammaOptedIn: contract.optedIn, approvalsByFix: contract.approvalsByFix },
        date: weather.recorded ? weather.fetchedAt.slice(0, 10) : undefined,
      });
    })()
      .then((r) => {
        if (cancelled) return;
        setApiDecision(r.decision); setApiMessage(r.messageText ?? null);
        setApiMsgMeta(r.message ?? null); setApiVoice(r.voice ?? null);
        setApiStatus('aws'); setApiError(null);
      })
      .catch((err) => {
        if (cancelled) return;
        const status = (err as { status?: number })?.status;
        if (!isDemo && (status === 401 || status === 403)) { props.onSessionExpired?.(); return; }
        setApiStatus('fallback'); setApiDecision(null); setApiMessage(null); setApiMsgMeta(null); setApiVoice(null);
        setApiError(err instanceof Error ? err.message : 'API failed');
      });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room, weather, isDemo, contract.optedIn]);

  const useDemoWeather = () => {
    setWeatherMode('demo'); setWeather(demoWeather); setLiveStatus('idle');
    setLiveError(null); setApplied(false);
    setOutlook(recordedOutlook()); setOutlookLive(false);
  };
  const useLiveWeather = async () => {
    setWeatherMode('live'); setLiveStatus('loading'); setLiveError(null); setApplied(false);
    try {
      const now = new Date();
      const at = { now, latitude: liveCity.latitude, longitude: liveCity.longitude };
      const [live, nights] = await Promise.allSettled([fetchLiveWeather(at), fetchLiveOutlook(at)]);
      if (live.status === 'rejected') throw live.reason;
      setWeather(live.value); setLiveWindow(nightWindowLabel(now)); setLiveStatus('live');
      if (nights.status === 'fulfilled') { setOutlook(nights.value); setOutlookLive(true); }
      else { setOutlook(simulatedOutlook(live.value, now)); setOutlookLive(false); }
      toast(lang === 'hi' ? 'Live forecast aa gaya' : 'Live forecast loaded');
    } catch (err) {
      setWeather(demoWeather); setLiveWindow(null); setLiveStatus('fallback');
      setLiveError(err instanceof Error ? err.message : 'Live weather failed.');
      setOutlook(recordedOutlook()); setOutlookLive(false);
      toast(lang === 'hi' ? 'Live weather nahi mila — recorded night dikha rahe hain' : 'Live weather unavailable — showing the recorded night', 'warn');
    }
  };

  const outlookRows = useMemo(
    () => outlook.map((n) => ({ ...n, result: ensembleNight(room, n.weather, { runs: 80 }) })),
    [outlook, room],
  );

  const sandboxResult = useMemo(() => {
    const hours = Array.from({ length: sandbox.heaterHours }, (_, i) => 21 + i);
    const sRoom: RoomProfile = { ...room, heaterOnHours: hours, heaterType: sandbox.heaterHours ? (room.heaterType === 'none' ? 'electric' : room.heaterType) : room.heaterType };
    const sWeather: NightWeather = { ...weather, hourlyOutdoorC: weather.hourlyOutdoorC.map((v) => Math.round((v + sandbox.offset) * 10) / 10) };
    return ensembleNight(sRoom, sWeather, { runs: 80, draughtScale: sandbox.draughtScale });
  }, [sandbox, room, weather]);

  const activeBand = applied && decision.chosenEnsemble ? decision.chosenEnsemble.band : decision.baseline.band;
  const now = activeBand[Math.min(timeIdx, activeBand.length - 1)];
  const heaterOn = room.heaterOnHours.includes(now.hour);
  const isCustomRoom = room.id !== demoRoom.id;

  useEffect(() => {
    if (!playing) return;
    timer.current = window.setInterval(() => setTimeIdx((i) => (i + 1) % 15), 650);
    return () => { if (timer.current) clearInterval(timer.current); };
  }, [playing]);

  const voiceText = apiStatus === 'aws' && apiMessage ? apiMessage : decision.withheld
    ? `${room.parentName}, aaj raat Khayal ke paas pakki jaankari nahi hai, isliye koi salah nahi.`
    : decision.chosen
    ? `${room.parentName}, aaj raat bistar ke paas lagbhag ${decision.baseline.minBed.p50} degree ho sakta hai. Bas ek kaam kar dein: ${decision.chosen.titleHi}. Isse raat aaram se kategi.`
    : `${room.parentName}, aaj raat kamra theek rehna chahiye. Aaram se soiye.`;

  const speak = () => {
    if (!('speechSynthesis' in window)) { toast('Browser voice available nahi hai', 'warn'); return; }
    const u = new SpeechSynthesisUtterance(voiceText);
    u.lang = 'hi-IN'; u.rate = 0.92;
    speechSynthesis.cancel(); speechSynthesis.speak(u);
  };

  const morning = (f: MorningFeedback) => {
    const predicted = decision.baseline.minBed.p50;
    const reading = measured.trim() === '' ? NaN : Number(measured);
    const measuredResult = Number.isFinite(reading) ? calibrateFromMeasurement(room, reading, predicted) : null;
    if (measuredResult && !measuredResult.accepted) {
      toast(measuredResult.explanation, 'warn');
      return;
    }
    // A thermometer reading beats a feeling: it calibrates; the feeling is still logged.
    const { room: updated, explanation } = measuredResult ?? calibrateFromFeedback(room, f, predicted);
    setRoom(updated); setCalibrationNote(explanation); setMeasured('');
    const entry: HistoryEntry = {
      date: todayIST(), predictedMinC: predicted, feedback: f, simulated: false,
      ...(measuredResult ? { measuredMinC: reading } : {}),
    };
    setHistory((prev) => [...prev.filter((e) => !(e.date === todayIST() && !e.simulated)), entry]);
    // App: POST /me/history + PUT calibrated room. Demo: localStorage via effects.
    persist(() => props.onHistoryEntry?.(entry, updated),
      lang === 'hi' ? 'Check-in server par save nahi ho paya' : 'Check-in could not be saved to the server');
    toast(lang === 'hi' ? 'Check-in save ho gaya — Khayal seekh raha hai' : 'Check-in saved — Khayal is learning');
  };

  const approve = () => {
    setApprovedKey(decisionKey);
    const fixId = decision.chosen?.id;
    const next: ContractState = {
      ...contract, approvals: contract.approvals + 1,
      approvalsByFix: fixId ? { ...(contract.approvalsByFix ?? {}), [fixId]: (contract.approvalsByFix?.[fixId] ?? 0) + 1 } : contract.approvalsByFix,
    };
    setContract(next);
    persist(() => props.onContractChange?.(next),
      lang === 'hi' ? 'Approval save nahi ho paya' : 'Approval could not be saved');
    toast(isDemo
      ? (lang === 'hi' ? 'Approve ho gaya (demo)' : 'Approved (demo)')
      : (lang === 'hi' ? 'Approve ho gaya — Amma ko bheja jayega' : 'Approved — will be sent to Amma'));
  };

  const share = async () => {
    const sourceLabel = liveStatus === 'live' ? `LIVE weather, Open-Meteo ${liveCity.name}` : 'RECORDED night, Lucknow 19 Dec 2025 (Open-Meteo archive)';
    const text = shareText(room, decision, sourceLabel);
    try {
      if (navigator.share) { await navigator.share({ title: 'Khayal — aaj raat', text }); return; }
      throw new Error('no web share');
    } catch {
      try { await navigator.clipboard.writeText(text); toast(t.copied); }
      catch { toast(lang === 'hi' ? 'Copy nahi ho paya' : 'Could not copy', 'warn'); }
    }
  };

  const finishProfiler = () => {
    const sizes: Record<string, [number, number]> = { small: [3, 2.7], medium: [3.6, 3], large: [4.5, 3.6] };
    const [len, wid] = sizes[draft.size];
    const nextRoom: RoomProfile = {
      ...room,
      id: isDemo ? 'my-room' : room.id === demoRoom.id ? `room-${Date.now()}` : room.id,
      simulated: false,
      label: isDemo
        ? `${room.parentName} ka kamra (aapka profile · is device par saved)`
        : `${room.parentName} ka kamra`,
      roomLengthM: len, roomWidthM: wid, windowDirection: draft.direction, draught: draft.draught,
      heaterType: draft.heater === 'none' ? 'none' : draft.heater === 'oil' ? 'oil-radiator' : 'electric',
      heaterPowerW: draft.heater === 'oil' ? 800 : 1000,
      heaterOnHours: draft.heater === 'none' ? [] : draft.heater === 'oil' ? [21, 22, 23] : [21, 22],
      initialIndoorC: draft.bedding === 'light' ? 18 : draft.bedding === 'very-warm' ? 20 : 19,
    };
    updateRoom(nextRoom);
    setApplied(false); setProfilerOpen(false); setProfStep(0);
    toast(lang === 'hi' ? 'Kamra profile save ho gaya — simulation update ho gaya' : 'Room profile saved — simulation updated');
  };

  const resetDemo = () => {
    setRoom(demoRoom); setApplied(false); setAmmaReply(null); setCalibrationNote(null);
    saveJSON(DEMO_REPLY_KEY, null);
    toast(lang === 'hi' ? 'Demo room wapas aa gaya' : 'Demo room restored', 'info');
  };

  const acc = historyAccuracy(history);
  const mErr = measuredError(history);
  const engineLabel = apiStatus === 'aws' ? 'Simulation: live on AWS (Lambda, Sydney)'
    : apiStatus === 'loading' ? 'Simulation: asking AWS…'
    : apiStatus === 'fallback' ? `Simulation: in your browser (AWS API unreachable${apiError ? `: ${apiError}` : ''}) — labelled fallback`
    : 'Simulation: in your browser (local demo build)';

  const approvedLabel = isDemo ? t.approved
    : lang === 'hi' ? 'Approve ho gaya — Amma ko bheja jayega' : 'Approved — will be sent to Amma';
  const saveLabel = props.saveState === 'saving' ? 'Saving…'
    : props.saveState === 'saved' ? 'Saved ✓'
    : props.saveState === 'error' ? 'Save failed' : null;

  return (
    <MotionConfig reducedMotion="user">
      <div className="console">
        {onboarding && (
          <p className="sim-banner onboarding-banner" role="note">
            Welcome — profile Amma’s first room below (5 questions, 1 minute) and it
            will be saved to your account. The preview uses the demo room until you finish.
          </p>
        )}
        <header className="console-head">
          <motion.div className="console-title" initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }}
            transition={{ type: 'spring', stiffness: 120, damping: 20 }}>
            <p className="eyebrow"><MoonStar size={16} aria-hidden />
              {isDemo ? (lang === 'hi' ? 'Public demo · sign-in nahi chahiye' : 'Public demo · no sign-in') : (lang === 'hi' ? 'Aapka Khayal' : 'Your Khayal')}
            </p>
            <h1 className="console-h1">{lang === 'hi' ? 'Aaj raat, Amma ka kamra' : 'Tonight, at Amma’s bed'}</h1>
            <p className="console-context">
              <span className="ctx-item">
                <span className={`dot ${liveStatus === 'live' ? 'dot-live' : 'dot-recorded'}`} aria-hidden />
                {liveStatus === 'live'
                  ? (lang === 'hi' ? `Aaj raat ka asli forecast · ${liveCity.name}` : `Tonight’s real forecast · ${liveCity.name}`)
                  : (lang === 'hi' ? 'Asli beeti raat · Lucknow, 19 Dec 2025' : 'Real recorded night · Lucknow, 19 Dec 2025')}
              </span>
              <span className="ctx-item ctx-soft">
                {isDemo ? (isCustomRoom ? (lang === 'hi' ? 'aapka room (is device par)' : 'your room (this device)') : (lang === 'hi' ? 'simulated kamra' : 'simulated room'))
                  : (onboarding ? 'first room setup' : (lang === 'hi' ? 'aapke account mein saved' : 'saved to your account'))}
              </span>
            </p>
            {!isDemo && saveLabel && (
              <p className={`save-indicator save-${props.saveState}`} role="status" aria-live="polite">
                {saveLabel}
                {props.saveState === 'error' && props.onRetrySave && (
                  <button className="btn small" onClick={props.onRetrySave}>Retry</button>
                )}
              </p>
            )}
            {props.headerExtra}
          </motion.div>
          <div className="toolbar" role="toolbar" aria-label={lang === 'hi' ? 'Raat aur bhasha' : 'Night and language'}>
            <Segmented id="weather" ariaLabel="Weather source" value={weatherMode}
              onChange={(v) => (v === 'demo' ? useDemoWeather() : void useLiveWeather())}
              options={[
                { value: 'demo', label: lang === 'hi' ? 'Beeti raat' : 'Recorded' },
                { value: 'live', disabled: liveStatus === 'loading', label: liveStatus === 'loading' ? '…' : (lang === 'hi' ? 'Live' : 'Live tonight') },
              ]} />
            <Segmented id="lang" ariaLabel="Language" value={lang} onChange={setLang}
              options={[{ value: 'hi', label: 'हिंदी' }, { value: 'en', label: 'English' }]} />
            <button className="icon-btn on-dark" onClick={() => void share()} aria-label={t.share} title={t.share}><Share2 size={20} /></button>
          </div>
        </header>

        {/* ---------- VERDICT HERO: the answer first ---------- */}
        <motion.section className={`verdict-hero risk-${decision.withheld ? 'withheld' : decision.risk}`} aria-labelledby="verdict-title"
          initial={{ opacity: 0, y: 22, scale: 0.985 }} animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ type: 'spring', stiffness: 110, damping: 18, delay: 0.08 }}>
          <div className="verdict-main">
            <span className={`risk risk-${decision.withheld ? 'amber' : decision.risk}`}>
              {decision.withheld ? (lang === 'hi' ? 'Saboot kam — koi salah nahi' : 'Not enough evidence')
                : decision.risk === 'red' ? (lang === 'hi' ? 'Aaj raat kuch karna hoga' : 'Needs action tonight')
                : decision.risk === 'amber' ? (lang === 'hi' ? 'Dhyaan rakhein' : 'Keep an eye tonight')
                : (lang === 'hi' ? 'Sab theek' : 'No action tonight')}
            </span>
            <h2 id="verdict-title" className="verdict-temp-big">
              <NumberTicker value={decision.baseline.minBed.p50} suffix="°C" />
              <span className="verdict-temp-label">{lang === 'hi' ? 'bistar par, sabse thanda pal' : 'at the bed, coldest moment'}
                <small>{decision.baseline.minBed.p10}–{decision.baseline.minBed.p90}°C · {decision.baseline.runs} {lang === 'hi' ? 'simulated raatein' : 'simulated nights'}</small>
              </span>
            </h2>
          </div>
          <div className="verdict-fix-box">
            {decision.chosen ? (
              <>
                <p className="verdict-kicker">{lang === 'hi' ? 'Aaj raat ka ek kaam' : 'Tonight’s one thing'}</p>
                <p className="verdict-action">{lang === 'hi' ? decision.chosen.titleHi : decision.chosen.titleEn}</p>
                <div className="stat-chips">
                  <span className="stat-chip"><strong>+{decision.chosen.improvementC}°C</strong> {lang === 'hi' ? 'garam' : 'warmer'}</span>
                  <span className="stat-chip"><strong>{decision.chosen.oneTimeCostInr ? `₹${decision.chosen.oneTimeCostInr}` : '₹0'}</strong> {lang === 'hi' ? 'ek baar' : 'once'}</span>
                  <span className="stat-chip"><strong>{Math.round(decision.chosen.robustness * 100)}%</strong> {lang === 'hi' ? 'raaton mein kaam' : 'of nights'}</span>
                </div>
              </>
            ) : (
              <>
                <p className="verdict-kicker">{decision.withheld ? (lang === 'hi' ? 'Kyun?' : 'Why?') : (lang === 'hi' ? 'Aaj raat' : 'Tonight')}</p>
                <p className="verdict-action">{decision.withheld ? decision.withheld[0] : t.quiet}</p>
              </>
            )}
            <div className="verdict-actions">
              {decision.chosen && (
                <button className="btn primary" aria-pressed={applied}
                  onClick={() => { setApplied(!applied); scrollToId('tonight'); }}>
                  <Play size={18} /> {applied ? t.dryRunOff : (lang === 'hi' ? 'Fix lagakar dekho' : 'Preview the fix')}
                </button>
              )}
              {isDemo
                ? <button className="btn ghost" onClick={openDemoAmma}><Smartphone size={18} /> {lang === 'hi' ? 'Amma ka phone' : 'Amma’s phone'}</button>
                : <button className="btn ghost" onClick={() => scrollToId('amma')}><Volume2 size={18} /> {lang === 'hi' ? 'Amma ka sandesh' : 'Amma’s message'}</button>}
            </div>
          </div>
        </motion.section>

        <details className="provenance">
          <summary>
            <ShieldCheck size={16} aria-hidden />
            <span className={`chip ${liveStatus === 'live' ? 'chip-live' : 'chip-recorded'}`}>{liveStatus === 'live' ? 'LIVE' : liveStatus === 'fallback' ? 'RECORDED (fallback)' : 'RECORDED'}</span>
            <span className="chip">{isCustomRoom ? 'YOUR ROOM' : 'SIMULATED room'}</span>
            <span className="chip">{apiStatus === 'aws' ? 'AWS Lambda · Sydney' : apiStatus === 'loading' ? 'asking AWS…' : 'in-browser engine'}</span>
            <span className="chip">{apiStatus === 'aws' && apiMsgMeta?.source === 'bedrock' ? 'Bedrock + verifier' : 'template message'}</span>
            <span className="provenance-more">{lang === 'hi' ? 'Data kahan se?' : 'Where is this from?'}</span>
          </summary>
          <ul>
            <li><strong>Weather:</strong> {liveStatus === 'live' ? `${weather.source}, ${liveCity.name} (${liveCity.latitude}, ${liveCity.longitude}), fetched ${formatFetchedAt(weather.fetchedAt)}.` : demoWeather.source}</li>
            <li><strong>Room:</strong> {isCustomRoom ? 'your profile' : 'a SIMULATED demo room (top floor, north window, high draught)'}.</li>
            <li><strong>Engine:</strong> {engineLabel}.</li>
            <li><strong>Message:</strong> {apiStatus === 'aws' && apiMsgMeta?.source ? SOURCE_LABEL[apiMsgMeta.source] ?? apiMsgMeta.source : 'Fixed template in your browser (no model called)'}.</li>
          </ul>
        </details>

        <SectionNav ariaLabel={lang === 'hi' ? 'Hisse' : 'Sections'} links={[
          { id: 'tonight', label: lang === 'hi' ? 'Aaj raat' : 'Tonight' },
          { id: 'week', label: lang === 'hi' ? '7 raatein' : 'Week' },
          { id: 'amma', label: lang === 'hi' ? 'Amma' : 'Amma hears it' },
          { id: 'morning', label: lang === 'hi' ? 'Subah' : 'Morning' },
          { id: 'room', label: lang === 'hi' ? 'Kamra' : 'Room' },
          { id: 'contract', label: lang === 'hi' ? 'Contract' : 'Contract' },
          ...(isDemo ? [{ id: 'method-section', label: lang === 'hi' ? 'Tareeka' : 'Method' }] : []),
        ]} />

        {/* ---------- TONIGHT: before ---------- */}
        <Reveal>
          <div className="bento tonight" id="tonight">
            <SpotlightCard className="scene-card">
              <div className="row between wrap">
                <h2>{room.label}</h2>
                <motion.span key={decision.risk} className={`risk risk-${decision.risk}`}
                  initial={{ scale: 0.85, opacity: 0 }} animate={{ scale: 1, opacity: 1 }}
                  transition={{ type: 'spring', stiffness: 300, damping: 18 }}>
                  {riskLabel(decision.risk)}
                </motion.span>
              </div>
              <div className="big-temp">
                <Thermometer size={30} aria-hidden />
                <NumberTicker value={decision.baseline.minBed.p50} suffix="°C" />
                <span className="big-temp-note">{t.minTonight}<br />
                  <small>({decision.baseline.minBed.p10}–{decision.baseline.minBed.p90}°C · {decision.baseline.runs} simulated raatein)</small>
                </span>
              </div>
              <RoomScene bedC={now.p50} label={now.label} draught={room.draught}
                sealed={applied && decision.chosen?.id === 'seal-window-gap'} heaterOn={heaterOn} />
              <div className="row scrub-row">
                <button className="btn" onClick={() => setPlaying(!playing)} aria-pressed={playing}>
                  {playing ? <Pause size={18} /> : <Play size={18} />} {playing ? t.pause : t.play}
                </button>
                <input type="range" min={0} max={14} value={timeIdx} aria-label="Time of night"
                  onChange={(e) => setTimeIdx(Number(e.target.value))} />
                <span className="scrub-readout"><strong>{now.label}</strong> · {t.outside} {now.outdoorC}°C · {t.bedNear} <strong>{now.p50}°C</strong></span>
              </div>
              <div className="chart-legend" aria-hidden>
                <span><i className="lg-band" /> {lang === 'hi' ? 'sambhavit daayra (p10–p90)' : 'likely range (p10–p90)'}</span>
                <span><i className="lg-line" /> {lang === 'hi' ? 'beech ka andaaza' : 'middle estimate'}</span>
                {applied && <span><i className="lg-fix" /> {lang === 'hi' ? 'fix ke saath' : 'with the fix'}</span>}
                <span><i className="lg-cold" /> {lang === 'hi' ? '13°C se neeche' : 'below 13°C'}</span>
              </div>
              <Chart decision={decision} applied={applied} timeIdx={timeIdx} />
              <p className="muted">Shaded band = uncertainty across {decision.baseline.runs} simulated nights. Band hi imaandaar jawab hai.</p>
              {liveStatus === 'loading' && <Skeleton lines={2} />}
              {liveStatus === 'live' ? (
                <p className="weather-note live-note">
                  <strong>Live weather:</strong> {weather.source} hourly forecast for {liveCity.name}{' '}
                  ({liveCity.latitude}, {liveCity.longitude}){liveWindow ? `, ${liveWindow}` : ''}.
                  Fetched {formatFetchedAt(weather.fetchedAt)}. Kamra ab bhi {isCustomRoom ? 'aapka saved profile' : 'simulated demo room'} hai.
                </p>
              ) : liveStatus === 'fallback' ? (
                <p className="weather-note fallback-note" role="alert">
                  <strong>Live weather nahi mila</strong>{liveError ? ` — ${liveError}` : ''}{' '}
                  Showing the <strong>RECORDED demo night</strong> instead ({demoWeather.source}).
                  Nothing below is tonight’s real forecast.{' '}
                  <button className="btn small" onClick={() => void useLiveWeather()}>Phir try karo</button>
                </p>
              ) : liveStatus === 'loading' ? (
                <p className="weather-note">Open-Meteo se {liveCity.name} ka live forecast la rahe hain…</p>
              ) : (
                <p className="weather-note">
                  <strong>Recorded night:</strong> {weather.source}. Real hourly temperatures, replayed — not tonight’s forecast.
                  Upar “{t.liveTonight}” dabao aaj raat ke asli forecast ke liye.
                </p>
              )}
            </SpotlightCard>

            <motion.section className="card decision glow-card"
              initial={{ opacity: 0, y: 30, scale: 0.98 }} whileInView={{ opacity: 1, y: 0, scale: 1 }}
              viewport={{ once: true, margin: '-40px' }}
              transition={{ type: 'spring', stiffness: 90, damping: 16, delay: 0.08 }}>
              {decision.chosen ? (
                <>
                  <p className="eyebrow"><ShieldCheck size={16} /> {t.tonight} · ek decision, bas</p>
                  <h2>{lang === 'hi' ? 'Yahi fix kyun?' : 'Why this fix'}</h2>
                  <p className="headline">{lang === 'hi' ? decision.chosen.titleHi : decision.chosen.titleEn}</p>
                  <p>{decision.chosen.detail}</p>
                  <ul className="facts">
                    <li>{t.cost}: <strong>{decision.chosen.oneTimeCostInr ? `₹${decision.chosen.oneTimeCostInr} one-time` : '₹0'}</strong>
                      {decision.chosen.nightlyCostInr ? ` + ₹${decision.chosen.nightlyCostInr}/night` : ''}</li>
                    <li>{t.gain}: <strong>+{decision.chosen.improvementC}°C</strong> {t.bedNear}
                      {' '}(min {decision.baseline.minBed.p50}° → {decision.chosen.newMinBedP50}°C)</li>
                    <li><strong>{Math.round(decision.chosen.robustness * 100)}%</strong> {t.robust}</li>
                  </ul>
                  <div className="row wrap">
                    <motion.button className="btn primary" whileTap={{ scale: 0.97 }} onClick={() => setApplied(!applied)} aria-pressed={applied}>
                      {applied ? t.dryRunOff : t.dryRun}
                    </motion.button>
                    <motion.button className={`btn ${approved ? 'approved' : ''}`} whileTap={{ scale: 0.97 }}
                      onClick={approve} disabled={approved}>
                      {approved ? <><Check size={18} /> {approvedLabel}</> : t.approve}
                    </motion.button>
                    <span className="muted small-note">
                      {fixApprovals >= CONTRACT_APPROVALS_NEEDED
                        ? (lang === 'hi' ? `Is fix ko ${fixApprovals} baar approve kiya — Khayal Contract se agli baar Amma ko seedha, family ko jagaye bina.` : `Approved ${fixApprovals}× — under the Khayal Contract Amma hears this fix directly next time; family not woken.`)
                        : (lang === 'hi' ? `Approvals: ${fixApprovals}/${CONTRACT_APPROVALS_NEEDED} — uske baad Amma ko seedha (agar Amma ne haan kaha ho).` : `Approvals: ${fixApprovals}/${CONTRACT_APPROVALS_NEEDED} — then Amma hears it directly (if she has opted in).`)}
                    </span>
                  </div>
                  <AnimatePresence>
                    {applied && (
                      <motion.p className="muted" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }}>
                        Dashed line = tonight re-simulated with the fix. {isDemo ? 'Kuch bhi Amma ko nahi bheja gaya —' : 'Abhi kuch nahi bheja gaya —'} family pehle approve karti hai.
                      </motion.p>
                    )}
                  </AnimatePresence>
                  <p className={`contact-plan contact-${contact.channel}`} role="note">
                    <strong>{lang === 'hi' ? 'Aaj raat kisko pata chalega:' : 'Who hears about tonight:'}</strong>{' '}
                    {contact.disturbs.length === 0 ? (lang === 'hi' ? 'koi nahi — app mein rahega' : 'nobody — it waits in the app')
                      : contact.disturbs.map((d) => (d === 'amma' ? 'Amma' : 'family')).join(' → ')}
                    {' · '}{contact.reason}
                  </p>
                  <details>
                    <summary>{t.whyNot}</summary>
                    <ul>{decision.ranked.map((r) => (
                      <li key={r.id}>{lang === 'hi' ? r.titleHi : r.titleEn} — +{r.improvementC}°C, robust {Math.round(r.robustness * 100)}%
                        {r.id === decision.chosen?.id ? ' ← chuna gaya' : ''}</li>
                    ))}</ul>
                  </details>
                </>
              ) : decision.withheld ? (
                <>
                  <p className="eyebrow"><Lock size={16} /> {t.tonight} · evidence threshold</p>
                  <h2>{lang === 'hi' ? 'Aaj raat Khayal andaaza nahi lagayega' : 'Khayal will not guess tonight'}</h2>
                  <ul className="facts">{decision.withheld.map((r) => <li key={r}>{r}</li>)}</ul>
                  <p className="muted">{lang === 'hi'
                    ? 'Kamzor saboot par salah dena, galat salah dene se bura hai. Koi sandesh nahi jayega.'
                    : 'Advising on weak evidence is worse than saying nothing. No message is sent.'}</p>
                </>
              ) : (
                <>
                  <p className="eyebrow"><ShieldCheck size={16} /> {t.tonight}</p>
                  <h2>{t.noThing}</h2>
                  <p className="headline">{lang === 'hi' ? decision.headlineHi : decision.headlineEn}</p>
                  <p className="muted">{t.quiet}</p>
                </>
              )}
            </motion.section>
          </div>
        </Reveal>

        {/* ---------- 7-NIGHT OUTLOOK ---------- */}
        <Reveal>
          <SpotlightCard id="week">
            <div className="row between wrap">
              <h2><CalendarRange size={22} /> {t.outlook}</h2>
              <span className={`badge ${outlookLive ? 'badge-green' : 'badge-amber'}`}>
                {outlookLive ? `LIVE · Open-Meteo, ${liveCity.name}` : liveStatus === 'idle' || liveStatus === 'fallback' ? 'RECORDED week · Lucknow 19–25 Dec 2025' : 'SIMULATED extension (fixed offsets)'}
              </span>
            </div>
            <p className="muted">
              {outlookLive
                ? 'Har raat ka asli forecast, usi kamre par simulate kiya gaya. Sirf laal raaton par Khayal bolega.'
                : outlook[0]?.weather.recorded
                  ? 'Saat asli beeti hui raatein (Lucknow, 19–25 Dec 2025, Open-Meteo archive), isi kamre par simulate ki gayi. Dekhiye — har raat laal nahi hoti; Khayal sirf laal raat par bolta hai.'
                  : 'Live outlook nahi mila — ye 7 raatein simulated hain (fixed offsets), aur saaf likha hai.'}
            </p>
            <div className="outlook-strip" role="list" aria-label="7 night outlook">
              {outlookRows.map((n, i) => (
                <motion.div key={n.label} role="listitem" className={`outlook-night risk-border-${n.result.risk}`}
                  initial={{ opacity: 0, y: 16 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }}
                  transition={{ delay: i * 0.06, type: 'spring', stiffness: 160, damping: 18 }}>
                  <span className="outlook-label">{n.label}</span>
                  <span className={`risk risk-${n.result.risk}`}>{n.result.risk.toUpperCase()}</span>
                  <strong className="outlook-temp">{n.result.minBed.p50}°C</strong>
                  <small>bistar par min<br />({n.result.minBed.p10}–{n.result.minBed.p90}°)</small>
                </motion.div>
              ))}
            </div>
          </SpotlightCard>
        </Reveal>

        {/* ---------- DURING: Amma + family circle ---------- */}
        <Reveal>
          <div className="bento two" id="amma">
            <SpotlightCard>
              <h2><Volume2 size={22} /> {t.voiceTitle}</h2>
              <p className="voice">“{voiceText}”</p>
              {apiVoice?.audioUrl ? (
                <div className="polly-player">
                  <span className="badge badge-green">Amazon Polly · Kajal · neural hi-IN · generated on AWS just now</span>
                  <audio controls src={apiVoice.audioUrl} preload="none" aria-label="Amma's voice message, Amazon Polly Kajal" />
                </div>
              ) : (
                <>
                  <button className="btn" onClick={speak}><Volume2 size={18} /> {t.listen}</button>
                  <p className="muted small-note">
                    {apiStatus === 'aws' && apiVoice?.source === 'fallback'
                      ? `Polly voice not generated here (${(apiVoice.problems ?? [])[0] ?? 'not needed tonight'}) — browser-voice preview, labelled.`
                      : 'Browser-voice preview. On AWS, Amazon Polly (Kajal, Hindi) makes the real voice file.'}
                  </p>
                </>
              )}
              <details className="ai-cage">
                <summary><Lock size={16} /> {lang === 'hi' ? 'AI pinjre mein: kisne likha, kya jaancha' : 'AI in a cage: who wrote this, what was checked'}</summary>
                <p><strong>{apiStatus === 'aws' && apiMsgMeta?.source ? SOURCE_LABEL[apiMsgMeta.source] ?? apiMsgMeta.source : 'Fixed template in your browser (no model called)'}.</strong>{' '}
                  Rules and physics decide the action; the model may only word it. A verifier checks the draft before anything reaches Amma; if any check fails, a fixed template goes out — labelled, never silent.</p>
                {apiMsgMeta?.checks?.length ? (
                  <ul className="check-list">{apiMsgMeta.checks.map((c) => (
                    <li key={c.name} className={c.passed ? 'pass' : 'fail'}>{c.passed ? '✓' : '✗'} <strong>{c.name}</strong> — {c.detail}</li>
                  ))}</ul>
                ) : (
                  <ul className="check-list">
                    <li className="pass">✓ <strong>Every temperature comes from the simulation</strong> — enforced for any model draft (±0.1°C).</li>
                    <li className="pass">✓ <strong>Every rupee amount is the fix’s real cost</strong>.</li>
                    <li className="pass">✓ <strong>Names the one chosen action, and no second one</strong>.</li>
                    <li className="pass">✓ <strong>No banned advice</strong> — never an angithi, a gas heater in a closed room, or a heater all night.</li>
                  </ul>
                )}
                {apiMsgMeta?.problems?.length ? <p className="muted small-note">Why the template: {apiMsgMeta.problems.join(' · ')}</p> : null}
                {apiMsgMeta?.rejectedDraft ? <p className="muted small-note">Rejected model draft: “{apiMsgMeta.rejectedDraft}”</p> : null}
              </details>
              <p className="muted">Amma needs no account and no app — one link on her phone, one message, three big buttons.</p>
              {isDemo ? (
                <button className="btn primary" onClick={openDemoAmma}><Smartphone size={18} /> {lang === 'hi' ? 'Amma ka phone kholo (demo)' : 'Open Amma’s phone (demo)'}</button>
              ) : (
                <div className="amma-link-panel">
                  {ammaUrl ? (
                    <>
                      <p><Link2 size={16} /> <strong>{lang === 'hi' ? 'Amma ka link' : 'Amma’s link'}:</strong> <code className="link-code">{ammaUrl}</code></p>
                      <div className="row wrap">
                        <a className="btn small primary" target="_blank" rel="noreferrer"
                          href={`https://wa.me/?text=${encodeURIComponent(`Amma, ye Khayal ka link hai — roz shaam ka ek sandesh yahan milega: ${ammaUrl}`)}`}>WhatsApp par bhejo</a>
                        <button className="btn small" onClick={() => { void navigator.clipboard?.writeText(ammaUrl).then(() => toast(t.copied)).catch(() => toast('Copy nahi hua', 'warn')); }}>Copy</button>
                        <a className="btn small" href={ammaUrl} target="_blank" rel="noreferrer">{lang === 'hi' ? 'Kholkar dekho' : 'Preview'}</a>
                        <button className="btn small" onClick={() => void props.onRevokeAmmaLink?.().then(() => toast('Link band kar diya', 'info')).catch(() => toast('Link band nahi hua', 'warn'))}>{lang === 'hi' ? 'Link band karo' : 'Revoke'}</button>
                      </div>
                      {!contract.optedIn && <p className="muted small-note">Amma ka opt-in band hai — link khulega par sandesh nahi dikhega. Neeche Khayal Contract mein chalu karein.</p>}
                    </>
                  ) : (
                    <button className="btn primary" disabled={onboarding} onClick={() => void props.onCreateAmmaLink?.().then(() => toast(lang === 'hi' ? 'Amma ka link ban gaya' : 'Amma’s link created')).catch(() => toast('Link nahi bana', 'warn'))}>
                      <Link2 size={18} /> {lang === 'hi' ? 'Amma ka link banao' : 'Create Amma’s link'}
                    </button>
                  )}
                </div>
              )}
              <div className="row big-buttons">
                {['Kar diya ✓', 'Nahi ho paya', 'Thand lag rahi hai'].map((label) => (
                  <motion.button key={label} whileTap={{ scale: 0.96 }}
                    className={`btn big ${ammaReply === label ? 'primary' : ''}`}
                    aria-pressed={ammaReply === label}
                    onClick={() => {
                      setAmmaReply(label);
                      if (isDemo) saveJSON(DEMO_REPLY_KEY, { reply: REPLY_ID[label], at: new Date().toISOString() });
                      toast(`Amma ka jawab: ${label}${isDemo ? ' (demo)' : ' (preview — Amma replies from her link)'}`, 'info');
                    }}>
                    {label}
                  </motion.button>
                ))}
              </div>
              <AnimatePresence mode="wait">
                {ammaReply && (
                  <motion.p key={ammaReply} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
                    {ammaReply === 'Kar diya ✓' && <>Family ko khabar mil gayi. Is hafte family ko <strong>0 baar</strong> jagaya gaya.{isDemo ? ' (demo)' : ''}</>}
                    {ammaReply === 'Nahi ho paya' && 'Koi baat nahi — Khayal family ko batayega aur doosra asaan option dega.'}
                    {ammaReply === 'Thand lag rahi hai' && 'Khayal pehle Amma se baat karega, phir family ko jagayega — sirf tab, jab zaroori ho.'}
                  </motion.p>
                )}
              </AnimatePresence>
            </SpotlightCard>

            <SpotlightCard>
              <h2><Users size={22} /> {t.family}</h2>
              <p className="muted">Escalation hamesha isi order mein — Amma pehle, family baad mein. {isDemo && <span className="badge badge-amber">demo states</span>}</p>
              {latestServerReply && !isDemo && (
                <p className="weather-note live-note" role="status">
                  <strong>Amma replied from her phone:</strong> “{REPLY_LABEL[latestServerReply.reply] ?? latestServerReply.reply}” at{' '}
                  {formatFetchedAt(latestServerReply.at)} · family {latestServerReply.family === 'alerted' ? 'ALERTED' : latestServerReply.family === 'in-app' ? 'told in the app' : 'not woken'}
                </p>
              )}
              <ol className="timeline">
                {[
                  { icon: <HeartHandshake size={20} />, name: 'Amma', role: 'pehle unse poochho',
                    state: ammaReply === 'Kar diya ✓' ? 'kar diya — sab theek' : ammaReply ? `jawab: ${ammaReply}` : 'sandesh ka intezaar',
                    tone: ammaReply === 'Kar diya ✓' ? 'green' : ammaReply === 'Thand lag rahi hai' ? 'red' : 'amber' },
                  { icon: <Users size={20} />, name: family[0]?.name ?? 'Family (beti/beta)', role: family[0]?.role || 'sirf jab Amma ko zaroorat ho',
                    state: ammaReply === 'Thand lag rahi hai' || ammaReply === 'Nahi ho paya' ? `khabar bheji gayi${isDemo ? ' (demo)' : ''}` : 'chup — jagaya nahi gaya',
                    tone: ammaReply === 'Thand lag rahi hai' ? 'red' : ammaReply === 'Nahi ho paya' ? 'amber' : 'green' },
                  { icon: <PhoneCall size={20} />, name: family[1]?.name ?? 'Backup (padosi / bhai)', role: family[1]?.role || 'aakhri sahara, paas wala',
                    state: 'standby — kabhi disturb nahi kiya is hafte', tone: 'green' },
                ].map((s, i) => (
                  <motion.li key={s.name} className="timeline-step"
                    initial={{ opacity: 0, x: -14 }} whileInView={{ opacity: 1, x: 0 }} viewport={{ once: true }}
                    transition={{ delay: i * 0.12, type: 'spring', stiffness: 140, damping: 18 }}>
                    <span className={`timeline-dot tone-${s.tone}`}>{s.icon}</span>
                    <span><strong>{s.name}</strong> <small className="muted">· {s.role}</small><br />
                      <span className={`state-chip tone-${s.tone}`}>{s.state}</span></span>
                  </motion.li>
                ))}
              </ol>
              <p className="muted">Quiet hours 10pm–7am: sirf RED raat ya Amma ka “thand lag rahi hai” hi family ko jagata hai. Baaki sab subah ki report mein.</p>
              <p className={`contact-plan contact-${contact.channel}`}><strong>Tonight’s plan:</strong> {contact.reason}</p>
            </SpotlightCard>
          </div>
        </Reveal>

        {/* ---------- AFTER: morning + history ---------- */}
        <Reveal>
          <div className="bento two" id="morning">
            <SpotlightCard>
              <h2>{t.morning}</h2>
              <p>{t.morningSub}</p>
              <label className="measured-input">
                <ThermoIcon size={18} /> {lang === 'hi' ? 'Thermometer reading subah 6 baje, bistar ke paas (optional, °C)' : 'Thermometer at the bed, 6am (optional, °C)'}
                <input type="number" inputMode="decimal" step="0.1" min={-5} max={35} value={measured}
                  placeholder="e.g. 11.4" onChange={(e) => setMeasured(e.target.value)} aria-label="Measured temperature at the bed" />
              </label>
              <p className="muted small-note">{lang === 'hi'
                ? '₹200 ka digital thermometer ehsaas se behtar hai: reading ho to model usi se seekhta hai (label: MEASURED).'
                : 'A ₹200 digital thermometer beats a feeling: with a reading, the model calibrates to it (labelled MEASURED).'}</p>
              <div className="row big-buttons">
                {([['theek-tha', 'Theek tha'], ['thand-lagi', 'Thand lagi'], ['zyada-garam', 'Zyada garam']] as [MorningFeedback, string][]).map(([f, label]) => (
                  <motion.button key={f} className="btn big" whileTap={{ scale: 0.96 }} onClick={() => morning(f)}>{label}</motion.button>
                ))}
              </div>
              {calibrationNote && (
                <p>{calibrationNote} <span className="muted">(calibration ×{room.calibrationFactor}, {room.calibrationNights} nights)</span></p>
              )}
              <p className="muted">{isDemo ? 'Har check-in is device par save hota hai' : 'Har check-in aapke account mein save hota hai'} aur kamre ka model sudhaarta hai. Har raat, ye apni galti se seekhta hai.</p>
            </SpotlightCard>

            <SpotlightCard>
              <div className="row between wrap">
                <h2><HistoryIcon size={22} /> {t.history}</h2>
                {isDemo && (
                  <button className="btn small" onClick={() => { setHistory(SEED_HISTORY); toast('History seed par reset (simulated)', 'info'); }}>
                    <RotateCcw size={15} /> reset
                  </button>
                )}
              </div>
              <p>
                Predicted vs felt: <strong>{acc.matched}/{acc.total}</strong> raaton mein ehsaas prediction se mila
                {acc.total ? <> (<NumberTicker value={Math.round((acc.matched / acc.total) * 100)} decimals={0} suffix="%" />)</> : null}.
              </p>
              {mErr.n > 0 && (
                <p>Predicted vs <span className="badge badge-green">MEASURED</span>: mean error <strong>{mErr.maeC}°C</strong> over {mErr.n} thermometer night{mErr.n > 1 ? 's' : ''}.</p>
              )}
              <div className="history-chart" role="img" aria-label="Past nights: predicted minimum bed temperature and how it felt">
                {history.slice(-10).map((e) => (
                  <div key={e.date + String(e.simulated)} className="history-col" title={`${e.date}: predicted ${e.predictedMinC}°C, felt ${e.feedback}${e.simulated ? ' (simulated seed)' : ''}`}>
                    <motion.div className={`history-bar feel-${e.feedback}`}
                      initial={{ height: 0 }} whileInView={{ height: `${Math.max(12, ((e.predictedMinC - 8) / 12) * 100)}%` }}
                      viewport={{ once: true }} transition={{ type: 'spring', stiffness: 90, damping: 16 }} />
                    <small>{e.predictedMinC}°</small>
                  </div>
                ))}
              </div>
              <ul className="history-list">
                {[...history].slice(-4).reverse().map((e) => (
                  <li key={e.date + String(e.simulated)}>
                    {e.date} · predicted {e.predictedMinC}°C{typeof e.measuredMinC === 'number' ? ` · measured ${e.measuredMinC}°C` : ''} · felt “{e.feedback}”
                    {e.simulated ? <span className="badge badge-amber">simulated seed</span> : <span className="badge badge-green">{isDemo ? 'is device par' : 'saved to your account'}</span>}
                  </li>
                ))}
              </ul>
              {history.length === 0 && <p className="muted">Abhi koi history nahi — pehla subah check-in yahan dikhega.</p>}
            </SpotlightCard>
          </div>
        </Reveal>

        {/* ---------- ROOM: profile · quick tweaks · what-if (one tabbed card) ---------- */}
        <Reveal>
          <SpotlightCard id="room">
            <div className="row between wrap card-head">
              <h2><Home size={22} /> {lang === 'hi' ? 'Amma ka kamra' : 'Amma’s room'}</h2>
              <div className="row wrap" style={{ marginTop: 0 }}>
                {isCustomRoom && <span className="badge badge-green">{isDemo ? 'saved on this device' : 'saved to your account'}</span>}
                {isDemo && <button className="btn small" onClick={resetDemo}><RotateCcw size={15} /> {t.resetDemo}</button>}
              </div>
            </div>
            <Tabs idPrefix="room" ariaLabel="Room tools" tabs={[
              { id: 'profile', label: <><Home size={16} aria-hidden /> {lang === 'hi' ? 'Profile' : 'Profile'}</>, content: (<>
            <p className="muted">5 sawaal, 1 minute. {isDemo ? 'Profile is device par save hota hai (localStorage), koi account nahi.' : 'Profile aapke account mein save hota hai.'} Simulation turant badal jaata hai.</p>
            {!profilerOpen ? (
              <button className="btn primary" onClick={() => setProfilerOpen(true)}>
                {isCustomRoom ? 'Profile phir se karo' : 'Apna kamra profile karo'}
              </button>
            ) : (
              <div className="profiler">
                <div className="profiler-progress" aria-hidden>
                  {PROFILER_STEPS.map((s, i) => (
                    <motion.span key={s.key} className={`prof-dot ${i <= profStep ? 'done' : ''}`} layout />
                  ))}
                </div>
                <AnimatePresence mode="wait">
                  <motion.div key={profStep} initial={{ opacity: 0, x: 28 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -28 }}
                    transition={{ type: 'spring', stiffness: 220, damping: 26 }}>
                    <h3>
                      {PROFILER_STEPS[profStep].icon === 'compass' ? <Compass size={20} /> : PROFILER_STEPS[profStep].icon === 'wind' ? <Wind size={20} />
                        : PROFILER_STEPS[profStep].icon === 'flame' ? <Flame size={20} /> : PROFILER_STEPS[profStep].icon === 'bed' ? <BedDouble size={20} /> : <Home size={20} />}{' '}
                      {lang === 'hi' ? PROFILER_STEPS[profStep].titleHi : PROFILER_STEPS[profStep].titleEn}
                      <small className="muted"> · {profStep + 1}/5</small>
                    </h3>
                    <div className="option-grid" role="radiogroup" aria-label={PROFILER_STEPS[profStep].titleEn}>
                      {PROFILER_STEPS[profStep].options.map((o) => {
                        const key = PROFILER_STEPS[profStep].key;
                        const selected = String(draft[key]) === o.value;
                        return (
                          <motion.button key={o.value} role="radio" aria-checked={selected} whileTap={{ scale: 0.97 }}
                            className={`option-card ${selected ? 'selected' : ''}`}
                            onClick={() => setDraft({ ...draft, [key]: o.value })}>
                            <strong>{lang === 'hi' ? o.hi : o.en}</strong>
                            <small>{o.note}</small>
                            {selected && <Check size={18} className="option-check" />}
                          </motion.button>
                        );
                      })}
                    </div>
                  </motion.div>
                </AnimatePresence>
                <div className="row between">
                  <button className="btn" disabled={profStep === 0} onClick={() => setProfStep(profStep - 1)}>
                    <ChevronLeft size={18} /> Peeche
                  </button>
                  {profStep < PROFILER_STEPS.length - 1 ? (
                    <button className="btn primary" onClick={() => setProfStep(profStep + 1)}>Aage <ChevronRight size={18} /></button>
                  ) : (
                    <button className="btn primary" onClick={finishProfiler}><Check size={18} /> {t.saved} — simulation chalao</button>
                  )}
                </div>
              </div>
            )}
              </>) },
              { id: 'tweaks', label: <><Wind size={16} aria-hidden /> {lang === 'hi' ? 'Jaldi badlo' : 'Quick tweaks'}</>, content: (<>
            <div className="row wrap">
              <label>Shahar (city)
                <select value={CITIES.some((c) => c.name === room.city) ? room.city : ''} onChange={(e) => {
                  const c = CITIES.find((x) => x.name === e.target.value);
                  if (c) updateRoom({ ...room, city: c.name, latitude: c.latitude, longitude: c.longitude });
                }}>
                  {!CITIES.some((c) => c.name === room.city) && <option value="">{room.city}</option>}
                  {CITIES.map((c) => <option key={c.name} value={c.name}>{c.name}</option>)}
                </select></label>
              <label>Hawa (draught)
                <select value={room.draught} onChange={(e) => { updateRoom({ ...room, draught: e.target.value as DraughtLevel }); setApplied(false); }}>
                  <option value="low">Kam</option><option value="medium">Beech mein</option><option value="high">Zyada</option>
                </select></label>
              <label>Bistar kahan hai
                <select value={room.bedPosition} onChange={(e) => { updateRoom({ ...room, bedPosition: e.target.value as BedPosition }); setApplied(false); }}>
                  <option value="near-window">Khidki ke paas</option><option value="middle">Beech mein</option><option value="far-from-window">Khidki se door</option>
                </select></label>
              <label><input type="checkbox" checked={room.heaterOnHours.length > 0}
                onChange={(e) => updateRoom({ ...room, heaterOnHours: e.target.checked ? [21, 22] : [] })} /> Heater 9–11pm</label>
            </div>
              </>) },
              { id: 'whatif', label: <><FlaskConical size={16} aria-hidden /> {lang === 'hi' ? 'Agar…' : 'What if'}</>, content: (<>
              <span className="badge badge-amber">sandbox — aaj raat nahi badlega</span>
              <p className="muted">Sliders ghumao, simulation live chalega. Ye sirf khelne/samajhne ke liye hai; asli decision upar wala hai.</p>
              <label className="slider-row">Bahar ka taapmaan {sandbox.offset > 0 ? '+' : ''}{sandbox.offset.toFixed(1)}°C
                <input type="range" min={-4} max={4} step={0.5} value={sandbox.offset}
                  onChange={(e) => setSandbox({ ...sandbox, offset: Number(e.target.value) })} /></label>
              <label className="slider-row">Hawa ka risaav (draught) ×{sandbox.draughtScale.toFixed(1)}
                <input type="range" min={0.4} max={1.8} step={0.1} value={sandbox.draughtScale}
                  onChange={(e) => setSandbox({ ...sandbox, draughtScale: Number(e.target.value) })} /></label>
              <label className="slider-row">Heater {sandbox.heaterHours} ghante (9pm se)
                <input type="range" min={0} max={4} step={1} value={sandbox.heaterHours}
                  onChange={(e) => setSandbox({ ...sandbox, heaterHours: Number(e.target.value) })} /></label>
              <div className="sandbox-result">
                <span className={`risk risk-${sandboxResult.risk}`}>{sandboxResult.risk.toUpperCase()}</span>
                <strong><NumberTicker value={sandboxResult.minBed.p50} suffix="°C" /></strong>
                <span className="muted">bistar par min ({sandboxResult.minBed.p10}–{sandboxResult.minBed.p90}°C)
                  · aaj raat se {sandboxResult.minBed.p50 - decision.baseline.minBed.p50 >= 0 ? '+' : ''}
                  {(sandboxResult.minBed.p50 - decision.baseline.minBed.p50).toFixed(1)}°C</span>
              </div>
              <button className="btn small" onClick={() => setSandbox({ offset: 0, draughtScale: 1, heaterHours: 2 })}>
                <RotateCcw size={15} /> Sandbox reset
              </button>
              </>) },
            ]} />
          </SpotlightCard>
        </Reveal>

        {/* ---------- CONTRACT ---------- */}
        <Reveal>
          <SpotlightCard id="contract" className="contract-card">
              <h2><ScrollText size={22} /> {t.contract}</h2>
              <p>Khayal ka vaada, saaf shabdon mein — Amma ki marzi sabse pehle.</p>
              <ul className="contract-rules">
                <li>Ek raat, <strong>ek decision</strong> se zyada kabhi nahi.</li>
                <li><strong>Quiet unless it matters:</strong> GREEN/AMBER raaton mein family ko jagaya nahi jaata.</li>
                <li>No camera, no location tracking. Family sirf kamre ki garmi dekhti hai, Amma ki zindagi nahi.</li>
                <li>Amma kabhi bhi band kar sakti hain — ek tap, koi sawaal nahi.</li>
                <li>Family ek hi fix ko {CONTRACT_APPROVALS_NEEDED} baar approve kare, to agli baar Amma ko seedha — <strong>family ko jagaye bina</strong>.</li>
              </ul>
              <div className="row between wrap">
                <span><strong>{contract.optedIn ? 'Amma ne haan kaha hai' : 'Amma ki haan baaki hai'}</strong><br />
                  <small className="muted">Consent ke bina koi sandesh nahi jaata.{isDemo ? ' (demo toggle)' : ''}</small></span>
                <Toggle checked={contract.optedIn} label="Amma ka opt-in"
                  onChange={(v) => {
                    const next = { ...contract, optedIn: v };
                    setContract(next);
                    persist(() => props.onContractChange?.(next), 'Contract save nahi ho paya');
                    toast(v ? `Opt-in on${isDemo ? ' (demo)' : ''}` : `Opt-in off — Khayal chup rahega${isDemo ? ' (demo)' : ''}`, 'info');
                  }} />
              </div>
              <div className="contract-stats">
                <div><strong><NumberTicker value={contract.approvals} decimals={0} /></strong><small>family approvals ({isDemo ? 'is device par' : 'your account'})</small></div>
                <div><strong>{Object.values(contract.approvalsByFix ?? {}).filter((n) => n >= CONTRACT_APPROVALS_NEEDED).length}</strong><small>fixes Amma ko seedha (contract)</small></div>
                <div><strong>{contact.disturbs.includes('family') ? 1 : 0}</strong><small>aaj raat family ko jagaya jayega</small></div>
              </div>
          </SpotlightCard>
        </Reveal>

        {/* ---------- HOW IT WORKS: live/demo/next + method (demo page) ---------- */}
        {isDemo && (
        <Reveal>
          <SpotlightCard id="method-section">
            <h2><ShieldCheck size={22} /> {lang === 'hi' ? 'Kaise kaam karta hai, imaandaari se' : 'How it works, honestly'}</h2>
            <Tabs idPrefix="how" ariaLabel="How it works" tabs={[
              { id: 'live', label: lang === 'hi' ? 'Kya live hai' : 'What is live', content: (<>
                <LiveDemoNext />
                <p className="muted">Estimated running cost at demo scale: under $1/month (serverless, pay-per-request). Khayal is a planning aid, not a medical device and not a thermometer.</p>
              </>) },
              { id: 'method', label: t.method, content: (
            <ul>
              <li><strong>Estimate hai, thermometer nahi.</strong> A lumped-capacitance thermal model (walls, window, draughts, heater, winter sun by window direction) run as an ensemble of 120 nights over weather and room uncertainty. The band is the honest answer; the line is just its middle.</li>
              <li><strong>Real data, labelled.</strong> The demo night is a <strong>RECORDED</strong> real night — Lucknow, 19 Dec 2025, hourly temperatures from the Open-Meteo historical archive — replayed so judges see the same story every time. The room is <strong>SIMULATED</strong>. “Live tonight” fetches the real forecast for the room’s city.</li>
              <li><strong>Withhold below evidence.</strong> A live forecast older than 12 hours, an incomplete night, or an ensemble that disagrees by more than 6°C means Khayal gives no advice and says why.</li>
              <li><strong>One fix, chosen by code.</strong> Only an allowlisted fix that helps in at least 80% of paired simulated nights can be chosen, ranked by warmth per rupee. Never an angithi, a gas heater in a closed room, or a heater all night.</li>
              <li><strong>AI in a cage.</strong> Bedrock may only word the message. A verifier rejects any draft with a temperature or price the tools did not produce, a different or second action, or banned advice — then a fixed template goes out, labelled.</li>
              <li><strong>Quiet unless red, consent first.</strong> Green: silence. Amber: a tip in the family app, nobody messaged. Red: the family approves first; Amma is never contacted without her opt-in; after the family approves the same fix twice, Amma hears it directly and nobody is woken.</li>
              <li><strong>Morning learns.</strong> One tap (theek tha / thand lagi / zyada garam) or a ₹200 thermometer reading (MEASURED) calibrates the room’s heat-loss factor, bounded so one odd night cannot wreck it.</li>
              <li>13°C / 16°C are <strong>planning thresholds</strong> below WHO’s 18°C healthy-home guideline, not medical advice. No camera, no location tracking.</li>
            </ul>
              ) },
            ]} />
          </SpotlightCard>
        </Reveal>
        )}
      </div>
      <ToastStack toasts={toasts} />
    </MotionConfig>
  );
}

