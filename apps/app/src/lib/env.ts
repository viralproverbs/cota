/**
 * Build-time configuration. Everything here is public by design (it ships in the bundle); secrets never appear.
 * Without a Supabase key the app still works read-only from the static data; the features that need the
 * backend (alerts, reports, moderation) show what is missing instead of failing.
 */
export const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL ?? "https://irymayfhtnmjeanczuil.supabase.co";
export const SUPABASE_KEY = process.env.EXPO_PUBLIC_SUPABASE_KEY ?? "";
export const FUNCTIONS_URL = process.env.EXPO_PUBLIC_FUNCTIONS_URL ?? `${SUPABASE_URL}/functions/v1`;
export const VAPID_PUBLIC_KEY = process.env.EXPO_PUBLIC_VAPID_PUBLIC_KEY ?? "";
/** True when the app can talk to the backend (publishable key present). */
export const HAS_BACKEND = SUPABASE_KEY.length > 0;
export const HAS_PUSH = HAS_BACKEND && VAPID_PUBLIC_KEY.length > 0;
