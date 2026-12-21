export interface Env {
  DB: D1Database;
  LIBRARY: R2Bucket;
  MODELS: R2Bucket;
  AI: Ai;
  ASSETS: Fetcher;
  APP_URL: string;
  SOURCE_URL: string;
  BETTER_AUTH_SECRET: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  FACEBOOK_CLIENT_ID?: string;
  FACEBOOK_CLIENT_SECRET?: string;
  APPLE_CLIENT_ID?: string;
  APPLE_CLIENT_SECRET?: string;
}

/** Social providers stay configured and disabled until slice 4. */
export const SOCIAL_LOGIN = {
  google: { configured: true, enabled: false },
  facebook: { configured: true, enabled: false },
  apple: { configured: true, enabled: false },
} as const;
