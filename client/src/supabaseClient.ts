// Supabase client — null-safe. When VITE_SUPABASE_URL /
// VITE_SUPABASE_ANON_KEY are missing, supabase is null and the app keeps
// working exactly as before (no login gate, local data only). Set the two
// env vars on Netlify/Vercel to turn the login gate on.
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { AuthProfile } from "./authLogic";

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const isSupabaseConfigured = Boolean(url && anonKey);

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(url as string, anonKey as string)
  : null;

/** The logged-in user's profile row (public.profiles). Null when there
    is no row yet or the client is not configured. */
export async function fetchProfile(userId: string): Promise<AuthProfile | null> {
  if (!supabase) return null;
  const { data, error } = await supabase
    .from("profiles")
    .select("id, email, x_username, approved")
    .eq("id", userId)
    .maybeSingle();
  if (error || !data) return null;
  return data as AuthProfile;
}
