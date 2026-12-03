import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { LangProvider } from "./i18n";
import "./theme.css";
import { ensureSyncForUser, installStorageHook } from "./sync";
import { fetchProfile, isSupabaseConfigured, supabase } from "./supabaseClient";

/* Capture every localStorage write from the first one, so sync never
   misses an edit. The hook is a no-op until a user logs in. */
installStorageHook();

async function boot() {
  /* Returning user (a session already exists): pull the cloud rows
     into localStorage BEFORE the first render, so every useState
     initializer in the app reads the synced values. When there is no
     session, the network is down, or the sync table is not set up yet,
     the app simply starts local-only, exactly as before. */
  if (isSupabaseConfigured && supabase) {
    try {
      const { data } = await supabase.auth.getSession();
      const userId = data.session?.user.id ?? null;
      if (userId) {
        const profile = await fetchProfile(userId);
        if (profile && profile.approved) {
          await ensureSyncForUser(supabase, userId, window.localStorage);
        }
      }
    } catch {
      /* sync unavailable at boot — local-only, as before */
    }
  }
  const rootEl = document.getElementById("root");
  if (!rootEl) {
    throw new Error("missing root element");
  }
  createRoot(rootEl).render(
    <StrictMode>
      <LangProvider>
        <App />
      </LangProvider>
    </StrictMode>,
  );
}

void boot();
