import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { motion } from 'motion/react';
import { Check, HandHeart, Snowflake, Volume2, X } from 'lucide-react';
import demo from '../../contracts/demo-room.json';
import { decideTonight, type NightWeather, type RoomProfile } from '../../engine/src/index.js';
import { templateMessage } from '../../backend/src/agent.js';
import { ammaApi, type AmmaView } from './api.js';
import { loadJSON, saveJSON } from './lib.js';

/**
 * Amma's page. The beneficiary never operates the family app (Suraksha,
 * WristHeat): she opens one link the family sent her once, hears tonight's
 * one message in Hindi, and taps one of three big buttons. No account,
 * no password, no app install. Large type, high contrast, Hindi first.
 *
 * `#/amma/demo` is the labelled public demo: the recorded Lucknow night,
 * nothing leaves the browser, and the demo console in another tab sees the
 * reply (same-browser storage event), so both screens can be shown side by side.
 */

export const DEMO_REPLY_KEY = 'amma-demo-reply';
export type AmmaReplyId = 'kar-diya' | 'nahi-ho-paya' | 'thand-lag-rahi-hai';

const REPLIES: { id: AmmaReplyId; hi: string; en: string; icon: ReactNode; tone: string }[] = [
  { id: 'kar-diya', hi: 'Kar diya', en: 'Done', icon: <Check size={34} />, tone: 'green' },
  { id: 'nahi-ho-paya', hi: 'Nahi ho paya', en: 'Could not do it', icon: <X size={34} />, tone: 'amber' },
  { id: 'thand-lag-rahi-hai', hi: 'Thand lag rahi hai', en: 'I feel cold', icon: <Snowflake size={34} />, tone: 'red' },
];

const DEMO_RESPONSES: Record<AmmaReplyId, { textHi: string; family: string }> = {
  'kar-diya': { textHi: 'Shukriya! Family ko jagaya nahi jayega. Aaram se soiye.', family: 'not-woken' },
  'nahi-ho-paya': { textHi: 'Koi baat nahi. Family ko app mein bata diya hai, woh madad karenge.', family: 'in-app' },
  'thand-lag-rahi-hai': { textHi: 'Family ko turant khabar di gayi hai. Kambal odh lijiye, woh jaldi sampark karenge.', family: 'alerted' },
};

function demoView(): AmmaView {
  const room = demo.room as RoomProfile;
  const weather = demo.weather as NightWeather;
  const d = decideTonight(room, weather);
  return {
    parentName: room.parentName, date: '2025-12-19', optedIn: true, replies: [],
    risk: d.risk, action: d.chosen ? { titleHi: d.chosen.titleHi, titleEn: d.chosen.titleEn } : null,
    messageText: templateMessage(room, d), messageSource: 'template-fallback',
    audioUrl: null, voiceSource: 'demo', weatherSource: weather.source,
  };
}

export default function AmmaPage({ token }: { token: string }) {
  const isDemo = token === 'demo';
  const [view, setView] = useState<AmmaView | null>(() => (isDemo ? demoView() : null));
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<{ id: AmmaReplyId; textHi: string } | null>(null);
  const [sending, setSending] = useState<AmmaReplyId | null>(null);
  const [playing, setPlaying] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    document.documentElement.lang = 'hi';
    document.title = 'Khayal: aaj raat ka sandesh';
    if (isDemo) return;
    let cancelled = false;
    ammaApi.view(token)
      .then((v) => { if (!cancelled) setView(v); })
      .catch((err) => { if (!cancelled) setError(err instanceof Error ? err.message : 'Link nahi khula.'); });
    return () => { cancelled = true; };
  }, [token, isDemo]);

  const lastReply = useMemo(() => {
    if (sent) return sent;
    const r = view?.replies?.[view.replies.length - 1];
    return r ? { id: r.reply as AmmaReplyId, textHi: DEMO_RESPONSES[r.reply as AmmaReplyId]?.textHi ?? '' } : null;
  }, [sent, view]);

  const play = () => {
    if (view?.audioUrl && audioRef.current) {
      void audioRef.current.play();
      return;
    }
    if (!view?.messageText || !('speechSynthesis' in window)) return;
    const u = new SpeechSynthesisUtterance(view.messageText.replace(/°C/g, ' degree'));
    u.lang = 'hi-IN'; u.rate = 0.88;
    u.onend = () => setPlaying(false);
    speechSynthesis.cancel(); speechSynthesis.speak(u); setPlaying(true);
  };

  const reply = async (id: AmmaReplyId) => {
    setSending(id);
    try {
      if (isDemo) {
        const at = new Date().toISOString();
        saveJSON(DEMO_REPLY_KEY, { reply: id, at });
        setSent({ id, textHi: DEMO_RESPONSES[id].textHi });
      } else {
        const r = await ammaApi.reply(token, id);
        setSent({ id, textHi: r.textHi });
      }
    } catch {
      setError('Jawab nahi ja paya. Phir se dabaiye.');
    } finally { setSending(null); }
  };

  return (
    <div className="amma-page">
      {isDemo && (
        <p className="amma-demo-banner" role="note">
          Demo: Amma ke phone ka view, Lucknow ki 19 Dec 2025 ki raat. Yahan se kuch bheja nahi jaata.
        </p>
      )}
      {error && !view && <section className="amma-card"><h1>Link nahi khula</h1><p>{error}</p></section>}
      {!view && !error && <section className="amma-card"><p className="amma-big">Ek pal…</p></section>}
      {view && !view.optedIn && (
        <section className="amma-card">
          <h1>Namaste {view.parentName}</h1>
          <p className="amma-big">Khayal abhi aapke liye band hai.</p>
          <p>Aapki marzi ke bina koi sandesh nahi aata. Chalu karna ho to family se kahiye.</p>
        </section>
      )}
      {view && view.optedIn && (
        <motion.section className="amma-card" initial={{ opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }}>
          <p className="amma-eyebrow"><HandHeart size={22} /> Khayal · aaj raat</p>
          <h1>Namaste {view.parentName}</h1>
          {view.unavailable ? (
            <p className="amma-big">Aaj raat ki jaankari abhi nahi mili. Thand lage to family ko phone kijiye.</p>
          ) : (
            <>
              <p className="amma-message">{view.messageText}</p>
              {view.audioUrl && (
                <audio ref={audioRef} src={view.audioUrl} preload="auto"
                  onPlay={() => setPlaying(true)} onEnded={() => setPlaying(false)} onPause={() => setPlaying(false)} />
              )}
              <button className="amma-play" onClick={play} aria-label="Sandesh suniye">
                <Volume2 size={36} /> {playing ? 'Sun rahe hain…' : 'Suniye'}
              </button>
              <p className="amma-small">
                {view.audioUrl ? 'Awaaz: Amazon Polly (Kajal, Hindi)' : isDemo ? 'Demo: phone ki awaaz (Polly asli link par)' : 'Phone ki awaaz (Polly awaaz abhi nahi bani)'}
              </p>
            </>
          )}
          <div className="amma-buttons">
            {REPLIES.map((r) => (
              <motion.button key={r.id} whileTap={{ scale: 0.96 }}
                className={`amma-btn tone-${r.tone} ${lastReply?.id === r.id ? 'chosen' : ''}`}
                disabled={sending !== null} onClick={() => void reply(r.id)} aria-pressed={lastReply?.id === r.id}>
                {r.icon}<span>{r.hi}</span><small>{r.en}</small>
              </motion.button>
            ))}
          </div>
          {lastReply && (
            <motion.p className="amma-ack" role="status" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>{lastReply.textHi}</motion.p>
          )}
          {error && view && <p className="amma-small" role="alert">{error}</p>}
          <p className="amma-small">Ye andaaza hai, thermometer nahi. Tabiyat kharab lage to turant family ko ya 112 par phone kijiye.</p>
        </motion.section>
      )}
    </div>
  );
}

/** Demo console side: read the latest demo reply (same browser). */
export function readDemoReply(): { reply: AmmaReplyId; at: string } | null {
  return loadJSON<{ reply: AmmaReplyId; at: string } | null>(DEMO_REPLY_KEY, null);
}
