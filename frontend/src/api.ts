import type { RoomProfile } from '../../engine/src/index.js';
import { API_BASE } from './config.js';
import { getIdToken, AuthError } from './auth.js';
import {
  DEFAULT_CONTRACT, DEFAULT_FAMILY,
  type ContractState, type FamilyMember, type HistoryEntry, type Lang, type Preferences,
} from './lib.js';

/* Authorized API client. Contract (backend):
   GET    /me                {profile, rooms, history, contract, family, preferences}
   PUT    /me/profile        {displayName, language, contract, family, preferences}
   POST   /me/rooms          {room}
   PUT    /me/rooms/{id}     {room}
   DELETE /me/rooms/{id}
   POST   /me/history        {entry}
   POST   /me/simulate       {room, weather, date}   (via lib.fetchApiDecision)
   GET    /me/export
   DELETE /me
   Every call sends Authorization: Bearer <Cognito id token>. */

export interface Profile { displayName?: string; language?: Lang; email?: string }
export interface AmmaReplyRecord { roomId: string; date: string; at: string; reply: string; family: string }
export interface MeData {
  replies: AmmaReplyRecord[];
  ammaLinks: Record<string, string>;
  profile: Profile;
  rooms: RoomProfile[];
  history: HistoryEntry[];
  contract: ContractState;
  family: FamilyMember[];
  preferences: Preferences;
}
export interface ProfileUpdate {
  displayName?: string;
  language?: Lang;
  contract?: ContractState;
  family?: FamilyMember[];
  preferences?: Preferences;
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
    this.name = 'ApiError';
  }
  get isAuth() { return this.status === 401 || this.status === 403; }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  if (!API_BASE) throw new ApiError(0, 'API is not configured in this build (VITE_API_BASE missing).');
  let token: string;
  try {
    token = await getIdToken();
  } catch (err) {
    if (err instanceof AuthError) throw new ApiError(401, err.message);
    throw err;
  }
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15000);
  try {
    const res = await fetch(`${API_BASE}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${token}`,
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: ctrl.signal,
    });
    const text = await res.text();
    let payload: unknown = null;
    try { payload = text ? JSON.parse(text) : null; } catch { payload = text; }
    if (!res.ok) {
      const body = payload as { message?: string; error?: string; errors?: string[] } | null;
      const msg = body?.message || body?.error
        || (Array.isArray(body?.errors) ? body.errors.join('; ') : '')
        || `Request failed (HTTP ${res.status})`;
      throw new ApiError(res.status, res.status === 401 ? 'Your session has expired. Please sign in again.' : msg);
    }
    return payload as T;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    throw new ApiError(0, err instanceof Error && err.name === 'AbortError'
      ? 'The server took too long to respond. Please retry.'
      : 'Could not reach Khayal’s server. Check your connection and retry.');
  } finally {
    clearTimeout(timer);
  }
}

/* ---------- normalization (tolerant of wrapped room records) ---------- */
function normalizeRoom(raw: unknown): RoomProfile | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const inner = (r.room && typeof r.room === 'object' ? r.room : r) as Record<string, unknown>;
  if (typeof inner.label !== 'string' && typeof r.id !== 'string') return null;
  return { ...inner, id: String(inner.id ?? r.id ?? '') } as unknown as RoomProfile;
}

export function normalizeMe(raw: unknown): MeData {
  const m = (raw ?? {}) as Record<string, unknown>;
  const rawProfile = (m.profile ?? {}) as Record<string, unknown>;
  const profile: Profile = {
    displayName: typeof rawProfile.displayName === 'string' && rawProfile.displayName
      ? rawProfile.displayName : undefined,
    language: rawProfile.language === 'en' ? 'en'
      : rawProfile.language === 'hi' || rawProfile.language === 'hinglish' ? 'hi' : undefined,
    email: typeof rawProfile.email === 'string' ? rawProfile.email : undefined,
  };
  const roomsRaw = Array.isArray(m.rooms) ? m.rooms : [];
  const familyRaw = Array.isArray(m.family) ? m.family : [];
  return {
    replies: Array.isArray(m.replies) ? (m.replies as AmmaReplyRecord[]) : [],
    ammaLinks: (m.ammaLinks && typeof m.ammaLinks === 'object' ? m.ammaLinks : {}) as Record<string, string>,
    profile,
    rooms: roomsRaw.map(normalizeRoom).filter((r): r is RoomProfile => !!r && !!r.id),
    history: Array.isArray(m.history) ? (m.history as HistoryEntry[]) : [],
    contract: { ...DEFAULT_CONTRACT, ...((m.contract ?? {}) as Partial<ContractState>) },
    family: familyRaw.length
      ? familyRaw.map((f) => {
          const x = f as Partial<FamilyMember>;
          return { id: x.id, name: String(x.name ?? ''), role: String(x.role ?? '') };
        }).filter((f) => f.name)
      : DEFAULT_FAMILY,
    preferences: (m.preferences ?? {}) as Preferences,
  };
}

export const api = {
  async getMe(): Promise<MeData> {
    return normalizeMe(await request<unknown>('GET', '/me'));
  },
  async putProfile(update: ProfileUpdate): Promise<void> {
    const body: ProfileUpdate = { ...update };
    if (!body.displayName?.trim()) delete body.displayName;
    await request('PUT', '/me/profile', body);
  },
  async createRoom(room: RoomProfile): Promise<RoomProfile> {
    const res = await request<unknown>('POST', '/me/rooms', { room });
    return normalizeRoom(res) ?? normalizeRoom((res as { room?: unknown })?.room) ?? room;
  },
  async updateRoom(room: RoomProfile): Promise<void> {
    await request('PUT', `/me/rooms/${encodeURIComponent(room.id)}`, { room });
  },
  async deleteRoom(id: string): Promise<void> {
    await request('DELETE', `/me/rooms/${encodeURIComponent(id)}`);
  },
  async addHistory(entry: HistoryEntry): Promise<void> {
    await request('POST', '/me/history', { entry });
  },
  async createAmmaLink(roomId: string): Promise<string> {
    const res = await request<{ token: string }>('POST', `/me/rooms/${encodeURIComponent(roomId)}/amma-link`);
    return res.token;
  },
  async revokeAmmaLink(roomId: string): Promise<void> {
    await request('DELETE', `/me/rooms/${encodeURIComponent(roomId)}/amma-link`);
  },
  async exportData(): Promise<unknown> {
    return request<unknown>('GET', '/me/export');
  },
  async deleteAccount(): Promise<void> {
    await request('DELETE', '/me');
  },
};

/* ---------- Amma's page: public, token-scoped (no sign-in) ---------- */
export interface AmmaView {
  parentName: string; date: string; optedIn: boolean;
  replies: { reply: string; at: string }[];
  risk?: string; action?: { titleHi: string; titleEn: string } | null;
  messageText?: string; messageSource?: string;
  audioUrl?: string | null; voiceSource?: string; weatherSource?: string; unavailable?: string;
}
export interface AmmaReplyResult { reply: string; at: string; family: string; textHi: string; textEn: string }

async function publicJson<T>(method: string, path: string, body?: unknown): Promise<T> {
  if (!API_BASE) throw new ApiError(0, 'API is not configured in this build.');
  const res = await fetch(`${API_BASE}${path}`, {
    method,
    headers: body !== undefined ? { 'content-type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const payload = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new ApiError(res.status, payload.error ?? `HTTP ${res.status}`);
  return payload;
}
export const ammaApi = {
  view: (token: string) => publicJson<AmmaView>('GET', `/amma/${encodeURIComponent(token)}`),
  reply: (token: string, reply: string) => publicJson<AmmaReplyResult>('POST', `/amma/${encodeURIComponent(token)}/reply`, { reply }),
};
