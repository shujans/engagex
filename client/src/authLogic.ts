// Pure auth + username helpers — no React, no I/O, no Supabase import.
// Kept separate so the rules can be tested on their own.

export type AuthProfile = {
  id: string;
  email: string | null;
  x_username: string;
  approved: boolean;
};

/** Normalize an X username: trim, strip one leading @, trim again.
    The name is stored as entered, but comparison is always lowercase
    (see isOwnLink). */
export function normalizeUsername(input: string): string {
  let u = input.trim();
  if (u.startsWith("@")) u = u.slice(1);
  return u.trim();
}

/** True when a link's author is the user being excluded — compared
    case-insensitively. An empty exclusion excludes nothing, so the
    analyzer behaves exactly as before when nobody is logged in. */
export function isOwnLink(linkUser: string, excludeUsername: string): boolean {
  const ex = normalizeUsername(excludeUsername).toLowerCase();
  if (!ex) return false;
  return linkUser.trim().toLowerCase() === ex;
}

/* ---- auth form validity + the playful dodging submit button ---- */

export type AuthMode = "login" | "register";

export type AuthFormState = {
  mode: AuthMode;
  email: string;
  password: string;
  confirmPassword: string;
  xUsername: string;
};

/** Loose email shape check: something@something.something. */
export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

/** True when the auth form is complete enough to submit. Login needs a
    valid email and a non-empty password. Register also needs an X
    username, a password of at least 6 characters, and a matching
    confirm password. One helper for both the dodging button and the
    submit handlers, so both agree on what "valid" means. */
export function isAuthFormValid(f: AuthFormState): boolean {
  if (!isValidEmail(f.email) || !f.password) return false;
  if (f.mode === "login") return true;
  return (
    normalizeUsername(f.xUsername).length > 0 &&
    f.password.length >= 6 &&
    f.password === f.confirmPassword
  );
}

/** Dodge geometry: the submit button slides at most this far sideways,
    so it always stays inside the card. */
export const DODGE_MAX_PX = 120;
export const DODGE_STEP_PX = 60;

/** Next horizontal dodge offset. cursorLeft is true when the cursor is
    on the button's left half, so the button dodges right. When the
    button is already at the bound in the pushed direction it swings to
    the OPPOSITE bound instead of jumping back to the centre, so the
    button keeps travelling left-right without ever stopping in the
    middle (0 -> +60 -> +120 -> -120 -> -60 -> 0 -> +60 ...). The 0.3s
    CSS transition makes the swing smooth. */
export function nextDodgeOffset(current: number, cursorLeft: boolean): number {
  const dir = cursorLeft ? 1 : -1;
  const next = current + dir * DODGE_STEP_PX;
  if (next > DODGE_MAX_PX) return -DODGE_MAX_PX;
  if (next < -DODGE_MAX_PX) return DODGE_MAX_PX;
  return next;
}

/** Shrink steps for the dodging button: the first dodge halves it,
    every further dodge shrinks it a little more, down to a floor of
    0.3 — never smaller. A smaller button is harder to catch, which is
    the whole joke. */
export const DODGE_SCALE_FIRST = 0.5;
export const DODGE_SCALE_MIN = 0.3;
export const DODGE_SCALE_STEP = 0.05;

/** Next shrink factor for the dodging button. dodgeCount is how many
    dodges have already happened in this streak: the first dodge
    (count 0) halves the button to 0.5, each later dodge shrinks it by
    one step until the 0.3 floor. Rounded to 2 decimals so the steps
    stay exact (0.5, 0.45, 0.4, 0.35, 0.3). */
export function nextDodgeScale(current: number, dodgeCount: number): number {
  if (dodgeCount === 0) return DODGE_SCALE_FIRST;
  const next = Math.round((current - DODGE_SCALE_STEP) * 100) / 100;
  return Math.max(DODGE_SCALE_MIN, next);
}

/** How long the user has to keep chasing the button before the
    explanation popup is offered. */
export const DODGE_EXPLAIN_AFTER_MS = 45_000;

/** True when the dodge-explanation popup should be shown: the user has
    been chasing the button for at least 45 seconds and the popup has
    not been shown yet in this streak. firstDodgeAt is the timestamp
    (Date.now()) of the first dodge of the current streak, or null when
    there is no streak. */
export function shouldShowDodgeExplain(
  firstDodgeAt: number | null,
  now: number,
  alreadyShown: boolean,
): boolean {
  if (alreadyShown || firstDodgeAt === null) return false;
  return now - firstDodgeAt >= DODGE_EXPLAIN_AFTER_MS;
}

/* ---- X-username info popup: show once per browser ---- */

/** localStorage flag set the first time the X-username popup is
    dismissed, so it is shown at most once per browser. Storage is
    passed in (never touched directly) so the rule stays pure and
    testable; the component passes localStorage. */
export const X_POPUP_SEEN_KEY = "xcb-x-popup-seen";

/** True when the X-username popup was already dismissed once in this
    browser. A storage error (e.g. private mode) reads as "not seen",
    so the popup may show again — harmless. */
export function hasSeenXPopup(storage: Pick<Storage, "getItem">): boolean {
  try {
    return storage.getItem(X_POPUP_SEEN_KEY) === "1";
  } catch {
    return false;
  }
}

/** Remember that the X-username popup was dismissed, so it is never
    shown again in this browser. A storage error is swallowed: the
    popup may show again, but nothing else breaks. */
export function markXPopupSeen(storage: Pick<Storage, "setItem">): void {
  try {
    storage.setItem(X_POPUP_SEEN_KEY, "1");
  } catch {
    /* ignore: storage unavailable */
  }
}
