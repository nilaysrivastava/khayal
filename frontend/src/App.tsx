import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { Plus, Settings as SettingsIcon, Trash2 } from 'lucide-react';
import type { RoomProfile } from '../../engine/src/index.js';
import type { SaveState } from './Console.js';
import demoFixture from '../../contracts/demo-room.json';
// Console (chart/scene/profiler) is lazy so the landing page loads light.
const Console = lazy(() => import('./Console.js'));
const AmmaPage = lazy(() => import('./Amma.js'));
const demoRoom = demoFixture.room as RoomProfile;
import {
  AuthPage, ErrorPage, Footer, LandingPage, LoadingPage, MethodPage,
  NotFoundPage, PrivacyPage, SettingsPage, TopNav,
} from './pages.js';
import { getIdToken, restoreSession, signOut, type AuthUser } from './auth.js';
import { api, normalizeMe, ApiError, type MeData, type ProfileUpdate } from './api.js';
import { loadJSON, saveJSON, type ContractState, type HistoryEntry, type Lang } from './lib.js';
import { hashQuery, navigate, parseHash, type Route } from './router.js';
import { ToastStack, type Toast } from './components.js';

const PATCH = ['#b23a48', '#e07a3f', '#e9b44c', '#5b7553', '#38618c', '#7d4a6e', '#c96f4a', '#4a7d7a'];
const TITLES: Record<Route['name'], string> = {
  landing: 'Khayal ख़याल — Will Amma’s room be warm enough tonight?',
  demo: 'Khayal demo (recorded night) — tonight’s one thing',
  method: 'Method & honesty — Khayal',
  login: 'Sign in — Khayal',
  signup: 'Create account — Khayal',
  forgot: 'Reset password — Khayal',
  app: 'Tonight — Khayal',
  settings: 'Settings — Khayal',
  privacy: 'Privacy & terms — Khayal',
  amma: 'Khayal — aaj raat ka sandesh',
  'not-found': 'Not found — Khayal',
};

export default function App() {
  const [route, setRoute] = useState<Route>(() => parseHash(window.location.hash));
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authChecking, setAuthChecking] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);
  const [lang, setLangState] = useState<Lang>(() => loadJSON<Lang>('lang', 'hi'));
  const [me, setMe] = useState<MeData | null>(null);
  const [meLoading, setMeLoading] = useState(false);
  const [meError, setMeError] = useState<string | null>(null);
  const [saveState, setSaveState] = useState<SaveState>('idle');
  const [selectedRoomId, setSelectedRoomId] = useState<string | null>(null);
  const [addingRoom, setAddingRoom] = useState(false);
  const [confirmDeleteRoom, setConfirmDeleteRoom] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const toastId = useRef(0);
  const retryRef = useRef<(() => void) | null>(null);
  const langFromProfile = useRef(false);

  const toast = useCallback((text: string, kind: Toast['kind'] = 'ok', retry?: () => void) => {
    const id = ++toastId.current;
    setToasts((prev) => [...prev.slice(-2), {
      id, text, kind, action: retry ? { label: 'Retry', onClick: retry } : undefined,
    }]);
    setTimeout(() => setToasts((prev) => prev.filter((x) => x.id !== id)), retry ? 9000 : 4200);
  }, []);

  /* ---------- routing ---------- */
  useEffect(() => {
    const onHash = () => {
      setRoute(parseHash(window.location.hash));
      window.scrollTo({ top: 0 });
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  useEffect(() => { document.title = TITLES[route.name]; }, [route.name]);

  const setLang = useCallback((next: Lang) => {
    setLangState(next);
    saveJSON('lang', next);
  }, []);

  /* ---------- session ---------- */
  useEffect(() => {
    let cancelled = false;
    restoreSession()
      .then((restored) => { if (!cancelled) setUser(restored); })
      .finally(() => { if (!cancelled) setAuthChecking(false); });
    return () => { cancelled = true; };
  }, []);

  const handleSessionExpired = useCallback(() => {
    signOut();
    setUser(null); setMe(null); setSelectedRoomId(null);
    setNotice('Your session has expired. Please sign in again — your rooms are saved.');
    navigate('/login');
  }, []);

  const handleSignOut = useCallback(() => {
    signOut();
    setUser(null); setMe(null); setSelectedRoomId(null); setAddingRoom(false);
    setNotice(null);
    navigate('/');
    toast('Signed out. Amma ka khayal rakhna.', 'info');
  }, [toast]);

  const handleSignedIn = useCallback((signedIn: AuthUser) => {
    setUser(signedIn);
    setNotice(null);
    const returnTo = sessionStorage.getItem('khayal:returnTo');
    sessionStorage.removeItem('khayal:returnTo');
    navigate(returnTo === '/app/settings' ? '/app/settings' : '/app');
  }, []);

  /* protected routes */
  const isProtected = route.name === 'app' || route.name === 'settings';
  useEffect(() => {
    if (isProtected && !authChecking && !user) {
      sessionStorage.setItem('khayal:returnTo', route.name === 'settings' ? '/app/settings' : '/app');
      setNotice((prev) => prev ?? 'Sign in to open your Khayal — your rooms and history are saved to your account.');
      navigate('/login');
    }
  }, [isProtected, authChecking, user, route.name]);

  /* ---------- server state (/me) ---------- */
  const applyMe = useCallback((next: MeData) => {
    setMe(next);
    saveJSON('me-cache', next); // cache only — server is the source of truth
    setSelectedRoomId((prev) =>
      prev && next.rooms.some((r) => r.id === prev) ? prev : next.rooms[0]?.id ?? null);
    if (!langFromProfile.current && next.profile.language) {
      langFromProfile.current = true;
      setLang(next.profile.language);
    }
  }, [setLang]);

  const loadMe = useCallback(async () => {
    setMeLoading(true); setMeError(null);
    try {
      applyMe(await api.getMe());
    } catch (err) {
      if (err instanceof ApiError && err.isAuth) { handleSessionExpired(); return; }
      const message = err instanceof Error ? err.message : 'Could not load your account.';
      const cached = loadJSON<unknown>('me-cache', null);
      if (cached) {
        applyMe(normalizeMe(cached));
        setMeError(`${message} Showing your last saved copy from this device.`);
      } else {
        setMeError(message);
      }
    } finally { setMeLoading(false); }
  }, [applyMe, handleSessionExpired]);

  useEffect(() => {
    if (user && isProtected && !me && !meLoading && !meError) void loadMe();
  }, [user, isProtected, me, meLoading, meError, loadMe]);

  /** Run a save: Saving… → Saved ✓ / error (retry kept). Rethrows for callers. */
  const save = useCallback(async (op: () => Promise<void>): Promise<void> => {
    setSaveState('saving');
    try {
      await op();
      setSaveState('saved');
      retryRef.current = null;
      setTimeout(() => setSaveState((s) => (s === 'saved' ? 'idle' : s)), 2600);
    } catch (err) {
      if (err instanceof ApiError && err.isAuth) { handleSessionExpired(); throw err; }
      setSaveState('error');
      retryRef.current = () => { void save(op).catch(() => undefined); };
      throw err;
    }
  }, [handleSessionExpired]);

  const updateMe = useCallback((fn: (prev: MeData) => MeData) => {
    setMe((prev) => {
      if (!prev) return prev;
      const next = fn(prev);
      saveJSON('me-cache', next);
      return next;
    });
  }, []);

  /* ---------- persistence callbacks for the console ---------- */
  const onRoomChange = useCallback(async (room: RoomProfile) => {
    const exists = me?.rooms.some((r) => r.id === room.id);
    await save(async () => {
      const saved = exists ? room : await api.createRoom(room);
      if (exists) await api.updateRoom(room);
      updateMe((prev) => ({
        ...prev,
        rooms: exists
          ? prev.rooms.map((r) => (r.id === room.id ? room : r))
          : [...prev.rooms.filter((r) => r.id !== saved.id), saved],
      }));
      setSelectedRoomId(saved.id);
      setAddingRoom(false);
    });
  }, [me, save, updateMe]);

  const onHistoryEntry = useCallback(async (entry: HistoryEntry, calibratedRoom: RoomProfile) => {
    await save(async () => {
      await api.addHistory(entry);
      await api.updateRoom(calibratedRoom);
      updateMe((prev) => ({
        ...prev,
        history: [...prev.history.filter((e) => !(e.date === entry.date && !e.simulated)), entry],
        rooms: prev.rooms.map((r) => (r.id === calibratedRoom.id ? calibratedRoom : r)),
      }));
    });
  }, [save, updateMe]);

  const profilePayload = useCallback((patch: ProfileUpdate): ProfileUpdate => ({
    displayName: me?.profile.displayName,
    language: lang,
    contract: me?.contract,
    family: me?.family,
    preferences: me?.preferences,
    ...patch,
  }), [me, lang]);

  const onContractChange = useCallback(async (contract: ContractState) => {
    await save(async () => {
      await api.putProfile(profilePayload({ contract }));
      updateMe((prev) => ({ ...prev, contract }));
    });
  }, [save, profilePayload, updateMe]);

  const handleAppLangChange = useCallback((next: Lang) => {
    setLang(next);
    if (user && me) {
      void save(async () => {
        await api.putProfile(profilePayload({ language: next }));
        updateMe((prev) => ({ ...prev, profile: { ...prev.profile, language: next } }));
      }).catch(() => toast('Language preference could not be saved', 'warn'));
    }
  }, [setLang, user, me, save, profilePayload, updateMe, toast]);

  const onSaveSettings = useCallback(async (update: ProfileUpdate) => {
    await save(async () => {
      await api.putProfile(update);
      updateMe((prev) => ({
        ...prev,
        profile: { ...prev.profile, displayName: update.displayName, language: update.language },
        contract: update.contract ?? prev.contract,
        family: update.family ?? prev.family,
        preferences: update.preferences ?? prev.preferences,
      }));
    });
  }, [save, updateMe]);

  const onExport = useCallback(async () => {
    const data = await api.exportData();
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'khayal-export.json';
    a.click();
    URL.revokeObjectURL(url);
  }, []);

  const onDeleteAccount = useCallback(async () => {
    await api.deleteAccount();
    signOut();
    setUser(null); setMe(null);
    toast('Account deleted. Take care of Amma.', 'info');
    navigate('/');
  }, [toast]);

  const deleteRoom = useCallback(async (id: string) => {
    try {
      await save(async () => {
        await api.deleteRoom(id);
        updateMe((prev) => ({ ...prev, rooms: prev.rooms.filter((r) => r.id !== id) }));
        setSelectedRoomId((prev) => (prev === id ? null : prev));
      });
      setConfirmDeleteRoom(false);
      toast('Room deleted');
    } catch {
      toast('Could not delete the room', 'warn', () => void deleteRoom(id));
    }
  }, [save, updateMe, toast]);

  /* ---------- render ---------- */
  const selectedRoom = me?.rooms.find((r) => r.id === selectedRoomId) ?? me?.rooms[0] ?? null;
  const onboarding = Boolean(me && (me.rooms.length === 0 || addingRoom));

  let content: React.ReactNode;
  switch (route.name) {
    case 'landing':
      content = <LandingPage user={user} lang={lang} onLangChange={setLang} />;
      break;
    case 'demo':
      content = (
        <Suspense fallback={<LoadingPage label="Loading the demo…" />}>
          <Console mode="demo" lang={lang} onLangChange={setLang} />
        </Suspense>
      );
      break;
    case 'method':
      content = <MethodPage />;
      break;
    case 'privacy':
      content = <PrivacyPage />;
      break;
    case 'login':
    case 'signup':
    case 'forgot': {
      const expired = hashQuery(window.location.hash).get('notice') === 'expired';
      content = user && !authChecking ? (
        <div className="page">
          <section className="card auth-card">
            <h1 className="page-title">You are signed in</h1>
            <p>Signed in as {user.email}.</p>
            <div className="row wrap">
              <a className="btn primary" href="#/app">Open app</a>
              <button className="btn" onClick={handleSignOut}>Sign out</button>
            </div>
          </section>
        </div>
      ) : (
        <AuthPage key={route.name} mode={route.name}
          notice={notice ?? (expired ? 'Your session has expired. Please sign in again.' : null)}
          onSignedIn={handleSignedIn} />
      );
      break;
    }
    case 'app':
    case 'settings': {
      if (authChecking || !user || (meLoading && !me)) {
        content = <LoadingPage />;
      } else if (!me) {
        content = <ErrorPage message={meError ?? 'Could not load your account.'}
          onRetry={() => { setMeError(null); void loadMe(); }} />;
      } else if (route.name === 'settings') {
        content = (
          <SettingsPage me={me} user={user} lang={lang} onLangChange={handleAppLangChange}
            saveState={saveState} onSave={onSaveSettings}
            onExport={onExport} onDeleteAccount={onDeleteAccount} />
        );
      } else {
        content = (
          <>
            {meError && (
              <p className="weather-note fallback-note" role="alert">{meError}{' '}
                <button className="btn small" onClick={() => { setMeError(null); void loadMe(); }}>Retry</button>
              </p>
            )}
            <Suspense fallback={<LoadingPage />}>
            <Console
              key={onboarding ? 'onboarding' : selectedRoom?.id ?? 'none'}
              mode="app" lang={lang} onLangChange={handleAppLangChange}
              onboarding={onboarding}
              initialRoom={onboarding ? demoRoom : selectedRoom ?? demoRoom}
              initialHistory={me.history}
              initialContract={me.contract}
              family={me.family}
              saveState={saveState}
              onRetrySave={() => retryRef.current?.()}
              getIdTokenFn={getIdToken}
              onSessionExpired={handleSessionExpired}
              onRoomChange={onRoomChange}
              onHistoryEntry={onHistoryEntry}
              onContractChange={onContractChange}
              ammaToken={!onboarding && selectedRoom ? me.ammaLinks[selectedRoom.id] ?? null : null}
              ammaReplies={me.replies}
              onCreateAmmaLink={async () => {
                if (!selectedRoom) return;
                const token = await api.createAmmaLink(selectedRoom.id);
                updateMe((prev) => ({ ...prev, ammaLinks: { ...prev.ammaLinks, [selectedRoom.id]: token } }));
              }}
              onRevokeAmmaLink={async () => {
                if (!selectedRoom) return;
                await api.revokeAmmaLink(selectedRoom.id);
                updateMe((prev) => {
                  const links = { ...prev.ammaLinks }; delete links[selectedRoom.id];
                  return { ...prev, ammaLinks: links };
                });
              }}
              onRefreshReplies={async () => {
                const fresh = await api.getMe();
                updateMe((prev) => ({ ...prev, replies: fresh.replies }));
              }}
              headerExtra={addingRoom && me.rooms.length > 0 ? (
                <div className="room-switcher">
                  <button className="btn small" onClick={() => setAddingRoom(false)}>Cancel adding room</button>
                </div>
              ) : !onboarding && selectedRoom ? (
                <div className="room-switcher">
                  <label>
                    Room{' '}
                    <select value={selectedRoom.id} aria-label="Choose room"
                      onChange={(e) => { setSelectedRoomId(e.target.value); setConfirmDeleteRoom(false); }}>
                      {me.rooms.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
                    </select>
                  </label>
                  <button className="btn small" onClick={() => setAddingRoom(true)}>
                    <Plus size={16} /> Add room
                  </button>
                  <a className="btn small" href="#/app/settings"><SettingsIcon size={16} /> Settings</a>
                  {confirmDeleteRoom ? (
                    <>
                      <span>Delete this room?</span>
                      <button className="btn small danger" onClick={() => void deleteRoom(selectedRoom.id)}>Yes, delete</button>
                      <button className="btn small" onClick={() => setConfirmDeleteRoom(false)}>Keep</button>
                    </>
                  ) : (
                    <button className="btn small" onClick={() => setConfirmDeleteRoom(true)}>
                      <Trash2 size={16} /> Delete room
                    </button>
                  )}
                </div>
              ) : undefined}
            />
            </Suspense>
          </>
        );
      }
      break;
    }
    case 'amma':
      // Amma's page: no nav, no account chrome — one message, three buttons.
      return (
        <main className="amma-main">
          <Suspense fallback={<LoadingPage label="Ek pal…" />}>
            <AmmaPage token={route.token} />
          </Suspense>
        </main>
      );
    default:
      content = <NotFoundPage path={route.name === 'not-found' ? route.path : '/'} />;
  }

  return (
    <>
      <div className="patchwork" aria-hidden>
        {PATCH.concat(PATCH, PATCH).map((c, i) => <span key={i} style={{ background: c }} />)}
      </div>
      <TopNav user={user} route={route.name} onSignOut={handleSignOut} />
      <main>{content}</main>
      <Footer />
      <ToastStack toasts={toasts} />
    </>
  );
}
