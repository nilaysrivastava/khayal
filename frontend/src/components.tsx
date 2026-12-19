import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
import { AnimatePresence, animate, motion, useReducedMotion } from 'motion/react';
import { CheckCircle2, Info, TriangleAlert } from 'lucide-react';

/* 21st.dev-style primitives, implemented in-code for Khayal's design system. */

export function Reveal({ children, delay = 0, className }: { children: ReactNode; delay?: number; className?: string }) {
  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, y: 26 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: '-40px' }}
      transition={{ type: 'spring', stiffness: 90, damping: 18, delay }}
    >
      {children}
    </motion.div>
  );
}

/** Animated number ticker (spring-interpolated, tabular figures). */
export function NumberTicker({ value, decimals = 1, suffix = '' }: { value: number; decimals?: number; suffix?: string }) {
  const [display, setDisplay] = useState(value);
  const prev = useRef(value);
  const reduce = useReducedMotion();
  useEffect(() => {
    if (reduce) { setDisplay(value); prev.current = value; return; }
    const controls = animate(prev.current, value, {
      type: 'spring', stiffness: 70, damping: 16,
      onUpdate: (v) => setDisplay(v),
    });
    prev.current = value;
    return () => controls.stop();
  }, [value, reduce]);
  return <span className="ticker">{display.toFixed(decimals)}{suffix}</span>;
}

/** Card with a cursor-following warm spotlight (hover devices only via CSS). */
export function SpotlightCard({ children, className = '', id }: { children: ReactNode; className?: string; id?: string }) {
  const ref = useRef<HTMLElement | null>(null);
  return (
    <section
      ref={ref} id={id}
      className={`card spotlight ${className}`}
      onMouseMove={(e) => {
        const el = ref.current; if (!el) return;
        const r = el.getBoundingClientRect();
        el.style.setProperty('--mx', `${e.clientX - r.left}px`);
        el.style.setProperty('--my', `${e.clientY - r.top}px`);
      }}
    >
      {children}
    </section>
  );
}

/** Segmented control with a spring layout pill. */
export function Segmented<T extends string>({
  options, value, onChange, ariaLabel, id,
}: {
  options: { value: T; label: ReactNode; disabled?: boolean }[];
  value: T; onChange: (v: T) => void; ariaLabel: string; id: string;
}) {
  return (
    <div className="segmented" role="group" aria-label={ariaLabel}>
      {options.map((o) => (
        <button
          key={o.value}
          className={`seg-btn ${value === o.value ? 'active' : ''}`}
          aria-pressed={value === o.value}
          disabled={o.disabled}
          onClick={() => onChange(o.value)}
        >
          {value === o.value && (
            <motion.span layoutId={`seg-pill-${id}`} className="seg-pill"
              transition={{ type: 'spring', stiffness: 420, damping: 34 }} />
          )}
          <span className="seg-label">{o.label}</span>
        </button>
      ))}
    </div>
  );
}

/** Accessible switch with spring knob. */
export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label}
      className={`toggle ${checked ? 'on' : ''}`} onClick={() => onChange(!checked)}>
      <motion.span className="toggle-knob" layout transition={{ type: 'spring', stiffness: 500, damping: 32 }} />
    </button>
  );
}

export function Skeleton({ lines = 3 }: { lines?: number }) {
  return (
    <div className="skeleton" aria-hidden>
      {Array.from({ length: lines }, (_, i) => (
        <div key={i} className="skeleton-line" style={{ width: `${92 - i * 14}%` }} />
      ))}
    </div>
  );
}

/* ---------- toasts ---------- */
export interface Toast { id: number; text: string; kind: 'ok' | 'info' | 'warn'; action?: { label: string; onClick: () => void } }
export function ToastStack({ toasts }: { toasts: Toast[] }) {
  return (
    <div className="toast-stack" aria-live="polite">
      <AnimatePresence>
        {toasts.map((t) => (
          <motion.div key={t.id} className={`toast toast-${t.kind}`}
            initial={{ opacity: 0, y: 18, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.97 }}
            transition={{ type: 'spring', stiffness: 380, damping: 28 }}>
            {t.kind === 'ok' ? <CheckCircle2 size={19} /> : t.kind === 'warn' ? <TriangleAlert size={19} /> : <Info size={19} />}
            <span>{t.text}</span>{t.action && <button className="toast-action" onClick={t.action.onClick}>{t.action.label}</button>}
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}

/** Shared "what is live / demo / next" grid (landing, method, demo). Kept in one place so it never drifts. */
export function LiveDemoNext() {
  return (
    <div className="live-grid">
      <div className="live-col live-now">
        <h3>Live on AWS (Sydney)</h3>
        <ul>
          <li>HTTPS app served by API Gateway + Lambda (CloudFront is blocked on this new project)</li>
          <li>Simulation API (Lambda) with Cognito accounts and per-family rooms, history and contract in DynamoDB</li>
          <li>Nightly 6pm IST run (EventBridge) over every stored room, with live Open-Meteo weather fetched server-side</li>
          <li>Amma’s link: no-login page, Amazon Polly Kajal Hindi voice, one-tap reply recorded for the family</li>
          <li>Verifier and labelled template fallback for every message</li>
        </ul>
      </div>
      <div className="live-col">
        <h3>Demo here, labelled</h3>
        <ul>
          <li>RECORDED night and week (Lucknow, 19–25 Dec 2025, Open-Meteo archive), SIMULATED room</li>
          <li>Seeded history (marked “simulated seed”), Amma’s demo phone in a second window</li>
          <li>Bedrock invocation is blocked at account level on this new project, so messages use the labelled template; the verified Bedrock path is wired and tested</li>
        </ul>
      </div>
      <div className="live-col">
        <h3>Next in production</h3>
        <ul>
          <li>WhatsApp/SMS delivery for Indian numbers (DLT registration), so Amma’s message arrives without opening a link</li>
          <li>Step Functions escalation started by Amma’s reply or silence (deployed, not yet triggered)</li>
          <li>Validation against instrumented rooms, then a small consenting-family pilot</li>
          <li>CloudFront and Bedrock once the AWS project is verified</li>
        </ul>
      </div>
    </div>
  );
}

/* ---------- section nav: sticky, scroll-spy, sliding pill (21st.dev "animated tabs" pattern) ---------- */
export interface SectionLink { id: string; label: string }
export function SectionNav({ links, ariaLabel }: { links: SectionLink[]; ariaLabel: string }) {
  const [active, setActive] = useState(links[0]?.id);
  const listRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const els = links.map((l) => document.getElementById(l.id)).filter((e): e is HTMLElement => !!e);
    if (!els.length || !('IntersectionObserver' in window)) return;
    const io = new IntersectionObserver((entries) => {
      const visible = entries.filter((e) => e.isIntersecting)
        .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
      if (visible) setActive(visible.target.id);
    }, { rootMargin: '-120px 0px -55% 0px', threshold: 0 });
    els.forEach((e) => io.observe(e));
    return () => io.disconnect();
  }, [links]);
  useEffect(() => {
    // Keep the active pill visible in the horizontally scrolling strip (mobile).
    const btn = listRef.current?.querySelector<HTMLElement>(`[data-id="${active}"]`);
    btn?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
  }, [active]);
  const go = (id: string) => {
    const el = document.getElementById(id);
    if (!el) return;
    const y = el.getBoundingClientRect().top + window.scrollY - 128;
    window.scrollTo({ top: y, behavior: 'smooth' });
    setActive(id);
  };
  return (
    <nav className="section-nav" aria-label={ariaLabel}>
      <div className="section-nav-inner" ref={listRef}>
        {links.map((l) => (
          <button key={l.id} data-id={l.id} className={`section-link ${active === l.id ? 'active' : ''}`}
            aria-current={active === l.id ? 'true' : undefined} onClick={() => go(l.id)}>
            {active === l.id && (
              <motion.span layoutId="section-pill" className="section-pill"
                transition={{ type: 'spring', stiffness: 420, damping: 36 }} />
            )}
            <span className="section-label">{l.label}</span>
          </button>
        ))}
      </div>
    </nav>
  );
}

/* ---------- tabs with animated underline + crossfading panels ---------- */
export interface TabDef { id: string; label: ReactNode; content: ReactNode }
export function Tabs({ tabs, ariaLabel, idPrefix }: { tabs: TabDef[]; ariaLabel: string; idPrefix: string }) {
  const [active, setActive] = useState(tabs[0]?.id);
  const current = tabs.find((t) => t.id === active) ?? tabs[0];
  const onKey = (e: ReactKeyboardEvent, i: number) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    const next = tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
    setActive(next.id);
    document.getElementById(`${idPrefix}-tab-${next.id}`)?.focus();
  };
  return (
    <div className="tabs">
      <div className="tab-list" role="tablist" aria-label={ariaLabel}>
        {tabs.map((t, i) => (
          <button key={t.id} id={`${idPrefix}-tab-${t.id}`} role="tab" aria-selected={active === t.id}
            aria-controls={`${idPrefix}-panel`} tabIndex={active === t.id ? 0 : -1}
            className={`tab ${active === t.id ? 'active' : ''}`} onClick={() => setActive(t.id)} onKeyDown={(e) => onKey(e, i)}>
            {t.label}
            {active === t.id && <motion.span layoutId={`${idPrefix}-underline`} className="tab-underline"
              transition={{ type: 'spring', stiffness: 460, damping: 38 }} />}
          </button>
        ))}
      </div>
      <AnimatePresence mode="wait" initial={false}>
        <motion.div key={current.id} id={`${idPrefix}-panel`} role="tabpanel"
          aria-labelledby={`${idPrefix}-tab-${current.id}`} className="tab-panel"
          initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.18 }}>
          {current.content}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}

/* ---------- mobile menu sheet ---------- */
export function MenuSheet({ open, onClose, children }: { open: boolean; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    if (!open) return;
    const onEsc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onEsc);
    document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', onEsc); document.body.style.overflow = ''; };
  }, [open, onClose]);
  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div className="sheet-backdrop" onClick={onClose}
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }} />
          <motion.div className="sheet" role="dialog" aria-modal="true" aria-label="Menu"
            initial={{ y: '-100%' }} animate={{ y: 0 }} exit={{ y: '-100%' }}
            transition={{ type: 'spring', stiffness: 360, damping: 34 }}>
            {children}
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}
