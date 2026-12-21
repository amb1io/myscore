import { betterAuth } from "better-auth";
import type { Env } from "./env";
import { SOCIAL_LOGIN } from "./env";

export function createAuth(env: Env, request: Request) {
  const url = new URL(request.url);
  const baseURL = `${url.protocol}//${url.host}`;
  const socialProviders: Record<string, { clientId: string; clientSecret: string }> = {};

  // Keep provider blocks present so slice 4 can flip `enabled` without reshaping config.
  if (SOCIAL_LOGIN.google.enabled && env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET) {
    socialProviders.google = {
      clientId: env.GOOGLE_CLIENT_ID,
      clientSecret: env.GOOGLE_CLIENT_SECRET,
    };
  }
  if (SOCIAL_LOGIN.facebook.enabled && env.FACEBOOK_CLIENT_ID && env.FACEBOOK_CLIENT_SECRET) {
    socialProviders.facebook = {
      clientId: env.FACEBOOK_CLIENT_ID,
      clientSecret: env.FACEBOOK_CLIENT_SECRET,
    };
  }
  if (SOCIAL_LOGIN.apple.enabled && env.APPLE_CLIENT_ID && env.APPLE_CLIENT_SECRET) {
    socialProviders.apple = {
      clientId: env.APPLE_CLIENT_ID,
      clientSecret: env.APPLE_CLIENT_SECRET,
    };
  }

  return betterAuth({
    appName: "MyScore",
    baseURL,
    secret: env.BETTER_AUTH_SECRET,
    trustedOrigins: [baseURL, env.APP_URL].filter(Boolean),
    database: env.DB,
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: false,
    },
    socialProviders,
  });
}
