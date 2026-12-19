/* Build-time configuration (Vite env). All values are public client config , 
   Cognito pool/client ids and the API base URL are not secrets. */

export interface KhayalConfig {
  apiBase?: string;
  cognitoUserPoolId?: string;
  cognitoClientId?: string;
  awsRegion: string;
}

type Env = Record<string, string | undefined>;

/**
 * Derive the API base URL.
 * Preferred: VITE_API_BASE (e.g. https://…execute-api.ap-southeast-2.amazonaws.com).
 * Back-compat: VITE_API_URL pointing at …/simulate → strip the /simulate suffix.
 */
export function deriveApiBase(env: Env): string | undefined {
  const base = env.VITE_API_BASE?.trim().replace(/\/+$/, '');
  if (base) return base;
  const url = env.VITE_API_URL?.trim().replace(/\/+$/, '');
  if (!url) return undefined;
  return url.endsWith('/simulate') ? url.slice(0, -'/simulate'.length) : url;
}

export function configFromEnv(env: Env): KhayalConfig {
  return {
    apiBase: deriveApiBase(env),
    cognitoUserPoolId: env.VITE_COGNITO_USER_POOL_ID?.trim() || undefined,
    cognitoClientId: env.VITE_COGNITO_CLIENT_ID?.trim() || undefined,
    awsRegion: env.VITE_AWS_REGION?.trim() || 'ap-southeast-2',
  };
}

const viteEnv: Env =
  (import.meta as unknown as { env?: Env }).env ?? {};

export const CONFIG: KhayalConfig = configFromEnv(viteEnv);
export const API_BASE = CONFIG.apiBase;
/** Demo simulate endpoint: POST {VITE_API_BASE}/simulate */
export const SIMULATE_URL = API_BASE ? `${API_BASE}/simulate` : undefined;
export const AUTH_CONFIGURED = Boolean(CONFIG.cognitoUserPoolId && CONFIG.cognitoClientId);
