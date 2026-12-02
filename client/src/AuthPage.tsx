// AuthPage — register + login for EngageX (Supabase Auth).
// Only approved users (profiles.approved = true) get inside the app.
// The X username is collected at register time: it is the per-user filter
// for the Link Analyzer, so each user excludes their own links.

import { useEffect, useRef, useState, type FormEvent, type PointerEvent } from "react";
import { fetchProfile, supabase } from "./supabaseClient";
import {
  hasSeenXPopup,
  isAuthFormValid,
  markXPopupSeen,
  nextDodgeOffset,
  nextDodgeScale,
  normalizeUsername,
  shouldShowDodgeExplain,
  type AuthProfile,
} from "./authLogic";
import { LanguageSwitcher, translate, useLang, type Language } from "./i18n";

/** The profile row is created by a database trigger right after sign-up,
    so it is normally there already — one short retry covers any lag. */
async function loadProfileWithRetry(userId: string): Promise<AuthProfile | null> {
  const first = await fetchProfile(userId);
  if (first) return first;
  await new Promise((r) => setTimeout(r, 900));
  return fetchProfile(userId);
}

function mapAuthError(msg: string, lang: Language): string {
  const m = msg.toLowerCase();
  if (m.includes("invalid login credentials"))
    return translate(lang, "au.errInvalid");
  if (m.includes("already registered") || m.includes("already exists"))
    return translate(lang, "au.errRegistered");
  if (
    m.includes("at least 6") ||
    m.includes("weak password") ||
    m.includes("password should")
  )
    return translate(lang, "au.errWeak");
  if (m.includes("email not confirmed"))
    return translate(lang, "au.errNotConfirmed");
  if (m.includes("invalid email")) return translate(lang, "au.errInvalidEmail");
  return translate(lang, "au.errGeneric");
}

export function AuthPage({ onAuthed }: { onAuthed: (p: AuthProfile) => void }) {
  const { t, lang } = useLang();
  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [xUsername, setXUsername] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showXPopup, setShowXPopup] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");

  /* ---- playful dodging submit button ----
     While the form is invalid the button slides away from the mouse
     cursor. A valid form never dodges: the button stays still and can
     be clicked. The streak (first dodge time + whether the explainer
     was shown) lives in refs: it does not affect rendering. */
  const submitRef = useRef<HTMLButtonElement | null>(null);
  const [dodgeX, setDodgeX] = useState(0);
  /* Shrink factor: 1 at rest, 0.5 on the first dodge, then a little
     smaller on every further dodge, down to a 0.3 floor. */
  const [dodgeScale, setDodgeScale] = useState(1);
  const dodgeCountRef = useRef(0);
  const [showDodgePopup, setShowDodgePopup] = useState(false);
  const dodgeFirstAtRef = useRef<number | null>(null);
  const dodgeShownRef = useRef(false);
  const lastDodgeAtRef = useRef(0);

  const formValid = isAuthFormValid({ mode, email, password, confirmPassword, xUsername });

  /* The moment the form becomes valid the button stops dodging, grows
     back to full size, and the streak (and its 45-second timer) resets. */
  useEffect(() => {
    if (formValid) {
      dodgeFirstAtRef.current = null;
      dodgeShownRef.current = false;
      lastDodgeAtRef.current = 0;
      dodgeCountRef.current = 0;
      setDodgeX(0);
      setDodgeScale(1);
    }
  }, [formValid]);

  const resetDodgeStreak = () => {
    dodgeFirstAtRef.current = null;
    dodgeShownRef.current = false;
    lastDodgeAtRef.current = 0;
    dodgeCountRef.current = 0;
    setDodgeX(0);
    setDodgeScale(1);
    setShowDodgePopup(false);
  };

  /* Escape closes the dodge explainer popup. */
  useEffect(() => {
    if (!showDodgePopup) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setShowDodgePopup(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [showDodgePopup]);

  /* The X-username info popup is shown at most once per browser: the
     first dismiss (✕, outside click, or Escape) remembers it in
     localStorage, and later focuses never open it again. */
  const openXPopup = () => {
    if (!hasSeenXPopup(localStorage)) setShowXPopup(true);
  };
  const dismissXPopup = () => {
    markXPopupSeen(localStorage);
    setShowXPopup(false);
  };

  /* Escape closes the X-username popup (and remembers it was seen). */
  useEffect(() => {
    if (!showXPopup) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") dismissXPopup();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [showXPopup]);

  const handleDodge = (e: PointerEvent<HTMLButtonElement>) => {
    /* Mouse only: touch taps never dodge, they go straight to the
       normal validation error on submit. */
    if (e.pointerType !== "mouse") return;
    if (formValid || busy) return;
    const now = Date.now();
    /* One dodge per 200ms so the slide stays readable instead of
       jittering while the cursor moves across the button. */
    if (now - lastDodgeAtRef.current < 200) return;
    lastDodgeAtRef.current = now;
    const btn = submitRef.current;
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const cursorLeft = e.clientX < rect.left + rect.width / 2;
    setDodgeX((prev) => nextDodgeOffset(prev, cursorLeft));
    /* Shrink with every dodge: half size on the first dodge, then a
       little smaller each time, down to the 0.3 floor. */
    setDodgeScale((prev) => nextDodgeScale(prev, dodgeCountRef.current));
    dodgeCountRef.current += 1;
    if (dodgeFirstAtRef.current === null) dodgeFirstAtRef.current = now;
    if (shouldShowDodgeExplain(dodgeFirstAtRef.current, now, dodgeShownRef.current)) {
      dodgeShownRef.current = true;
      setShowDodgePopup(true);
    }
  };

  const switchMode = (m: "login" | "register") => {
    setMode(m);
    setError("");
    setInfo("");
    resetDodgeStreak();
  };

  const handleLogin = async () => {
    if (!supabase) return;
    if (!isAuthFormValid({ mode: "login", email, password, confirmPassword: "", xUsername: "" })) {
      if (!email.trim() || !password) setError(t("au.errBoth"));
      else setError(t("au.errInvalidEmail"));
      return;
    }
    setBusy(true);
    setError("");
    setInfo("");
    const { data, error: err } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });
    if (err) {
      setError(mapAuthError(err.message, lang));
      setBusy(false);
      return;
    }
    const userId = data.user?.id;
    if (!userId) {
      setError(t("au.errLoginFailed"));
      setBusy(false);
      return;
    }
    const profile = await loadProfileWithRetry(userId);
    if (!profile || !profile.approved) {
      await supabase.auth.signOut();
      setError(t("au.approval"));
      setBusy(false);
      return;
    }
    onAuthed(profile);
  };

  const handleRegister = async () => {
    if (!supabase) return;
    const username = normalizeUsername(xUsername);
    if (!isAuthFormValid({ mode: "register", email, password, confirmPassword, xUsername })) {
      if (!email.trim() || !password || !username) setError(t("au.errAllThree"));
      else if (password.length < 6) setError(t("au.errWeak"));
      else if (password !== confirmPassword) setError(t("au.errPasswordMismatch"));
      else setError(t("au.errInvalidEmail"));
      return;
    }
    setBusy(true);
    setError("");
    setInfo("");
    const { data, error: err } = await supabase.auth.signUp({
      email: email.trim(),
      password,
      options: { data: { x_username: username } },
    });
    if (err) {
      setError(mapAuthError(err.message, lang));
      setBusy(false);
      return;
    }
    /* Email confirmation ON থাকলে সেশন আসে না — তখন ইমেইল চেক করতে
       বলা হয়। Confirmation OFF থাকলে (সেটআপ গাইডের নিয়ম) সাথে সাথে
       সেশন আসে। */
    if (!data.session) {
      setInfo(t("au.infoConfirm"));
      setBusy(false);
      return;
    }
    const userId = data.user?.id;
    if (!userId) {
      setError(t("au.errRegisterFailed"));
      setBusy(false);
      return;
    }
    const profile = await loadProfileWithRetry(userId);
    if (!profile || !profile.approved) {
      await supabase.auth.signOut();
      setError(t("au.approval"));
      setBusy(false);
      return;
    }
    onAuthed(profile);
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (mode === "login") void handleLogin();
    else void handleRegister();
  };

  return (
    <div className="app">
      <div className="auth-page">
        <div className="auth-lang">
          <LanguageSwitcher />
        </div>
        <div className="auth-card">
          <div className="auth-brand">
            <img src="/engagex-logo.png" alt="" />
            <span>EngageX</span>
          </div>
          <p className="auth-tag">{t("au.tag")}</p>

          <div className="auth-tabs" role="tablist" aria-label={t("au.tabsAria")}>
            <button
              type="button"
              role="tab"
              aria-selected={mode === "login"}
              className={mode === "login" ? "on" : undefined}
              onClick={() => switchMode("login")}
            >
              {t("au.login")}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === "register"}
              className={mode === "register" ? "on" : undefined}
              onClick={() => switchMode("register")}
            >
              {t("au.register")}
            </button>
          </div>

          {error && (
            <p className="auth-error" role="alert">
              {error}
            </p>
          )}
          {info && (
            <p className="auth-info" role="status">
              {info}
            </p>
          )}

          <form onSubmit={submit}>
            {mode === "register" && (
              <>
                <label className="flabel" htmlFor="auth-xuser">
                  {t("au.xuser")}
                </label>
                <input
                  type="text"
                  id="auth-xuser"
                  className="mono"
                  placeholder={t("au.xuserPlaceholder")}
                  autoComplete="off"
                  spellCheck={false}
                  value={xUsername}
                  onChange={(e) => setXUsername(e.target.value)}
                  onFocus={openXPopup}
                  onClick={openXPopup}
                />
              </>
            )}

            <label className="flabel" htmlFor="auth-email">
              {t("au.email")}
            </label>
            <input
              type="email"
              id="auth-email"
              placeholder={t("au.emailPlaceholder")}
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
            <label className="flabel" htmlFor="auth-password">
              {t("au.password")}
            </label>
            <div className="keyrow">
              <input
                type={showPassword ? "text" : "password"}
                id="auth-password"
                placeholder={t("au.passwordPlaceholder")}
                autoComplete={mode === "login" ? "current-password" : "new-password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
              <button
                className="btn small"
                type="button"
                onClick={() => setShowPassword((s) => !s)}
              >
                {showPassword ? t("common.hide") : t("common.show")}
              </button>
            </div>

            {mode === "register" && (
              <>
                <label className="flabel" htmlFor="auth-confirm-password">
                  {t("au.confirmPassword")}
                </label>
                <input
                  type={showPassword ? "text" : "password"}
                  id="auth-confirm-password"
                  placeholder={t("au.confirmPasswordPlaceholder")}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                />
              </>
            )}

            <button
              ref={submitRef}
              className="btn primary auth-submit"
              type="submit"
              disabled={busy}
              style={
                dodgeX || dodgeScale !== 1
                  ? { transform: `translateX(${dodgeX}px) scale(${dodgeScale})` }
                  : undefined
              }
              onPointerMove={handleDodge}
            >
              {busy
                ? t("au.wait")
                : mode === "login"
                  ? t("au.loginBtn")
                  : t("au.registerBtn")}
            </button>
          </form>

          <p className="auth-foot">
            {mode === "login" ? (
              <>
                {t("au.noAccount")}{" "}
                <button type="button" onClick={() => switchMode("register")}>
                  {t("au.registerBtn")}
                </button>
              </>
            ) : (
              <>
                {t("au.hasAccount")}{" "}
                <button type="button" onClick={() => switchMode("login")}>
                  {t("au.loginBtn")}
                </button>
              </>
            )}
          </p>
        </div>
        <p className="credit">© 2026 dhakacrypto. Developed by 𝕾𝖍𝖚𝖏𝖆𝖓 𝕸𝖆𝖍𝖒𝖚𝖉</p>
      </div>

      {showXPopup && (
        <div
          className="auth-pop-overlay"
          onClick={dismissXPopup}
          role="presentation"
        >
          <div
            className="auth-pop"
            role="dialog"
            aria-label={t("au.popupAria")}
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              className="auth-pop-close"
              aria-label={t("common.close")}
              onClick={dismissXPopup}
            >
              ✕
            </button>
            <h3>{t("au.xuser")}</h3>
            <p>{t("au.popupText")}</p>
          </div>
        </div>
      )}

      {showDodgePopup && (
        <div
          className="auth-pop-overlay"
          onClick={() => setShowDodgePopup(false)}
          role="presentation"
        >
          <div
            className="auth-pop"
            role="dialog"
            aria-label={t("au.dodgeTitle")}
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              className="auth-pop-close"
              aria-label={t("common.close")}
              onClick={() => setShowDodgePopup(false)}
            >
              ✕
            </button>
            <h3>{t("au.dodgeTitle")}</h3>
            <p>{t("au.dodgeMsg")}</p>
          </div>
        </div>
      )}
    </div>
  );
}
