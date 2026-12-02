const TONES = ["friendly", "impressed", "curious", "supportive", "excited"];
function parseStatusLink(url) {
  const m = String(url || "").match(
    /(?:https?:\/\/)?(?:www\.)?(?:x\.com|twitter\.com)\/([A-Za-z0-9_]+)\/status\/(\d+)/i
  );
  if (!m || !m[1] || !m[2]) return null;
  return { user: m[1], id: m[2] };
}
function cleanWords(raw) {
  if (!raw) return [];
  let s = String(raw);
  s = s.replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{200D}]/gu, " ");
  s = s.replace(/[^\p{L}\p{N} ]+/gu, " ");
  s = s.replace(/\s+/g, " ").trim();
  return s ? s.split(" ").filter(Boolean) : [];
}
function cleanComment(raw, maxWords) {
  return cleanWords(raw).slice(0, maxWords).join(" ");
}
const BANNED_OPENINGS = {
  this: 1,
  that: 1,
  really: 1,
  glad: 1,
  watching: 1,
  just: 1,
  love: 1,
  great: 1,
  amazing: 1,
  honestly: 1,
  nice: 1
};
function bannedOpening(comment) {
  const first = cleanWords(comment)[0];
  if (!first) return null;
  return BANNED_OPENINGS[first.toLowerCase()] ? first : null;
}
async function fetchJson(url, ms = 12e3, headers = {}) {
  const ctrl = new AbortController();
  const to = setTimeout(() => ctrl.abort(), ms);
  try {
    const r = await fetch(url, { signal: ctrl.signal, headers });
    const json = await r.json().catch(() => null);
    return { status: r.status, json };
  } finally {
    clearTimeout(to);
  }
}
function decodeEntities(str) {
  return String(str || "").replace(/&#(\d+);/g, (_m, n) => String.fromCodePoint(Number(n))).replace(/&#x([0-9a-fA-F]+);/g, (_m, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
}
function textFromOembedHtml(html) {
  if (!html) return "";
  const s = String(html);
  const pm = s.match(/<p[^>]*>([\s\S]*?)<\/p>/i);
  let inner = pm && pm[1] ? pm[1] : s;
  inner = inner.replace(/<br\s*\/?>/gi, "\n");
  inner = inner.replace(/<[^>]+>/g, " ");
  inner = decodeEntities(inner);
  return inner.replace(/\s+\n/g, "\n").replace(/[ \t]+/g, " ").trim();
}
async function readTweetServer(user, id) {
  let sawNotFound = false;
  const canonical = `https://x.com/${user}/status/${id}`;
  try {
    const { status, json } = await fetchJson(`https://api.vxtwitter.com/${user}/status/${id}`);
    if (status === 404) sawNotFound = true;
    else if (json && typeof json.text === "string" && json.text.trim()) {
      return {
        data: {
          text: json.text,
          author: typeof json.user_name === "string" && json.user_name ? json.user_name : user,
          handle: typeof json.user_screen_name === "string" && json.user_screen_name ? json.user_screen_name : user
        },
        kind: "not_found"
      };
    } else if (status >= 200 && status < 300) sawNotFound = true;
  } catch {
  }
  try {
    const { status, json } = await fetchJson(`https://api.fxtwitter.com/${user}/status/${id}`);
    if (status === 404 || json && json.code === 404) sawNotFound = true;
    else if (json && json.tweet && typeof json.tweet.text === "string" && json.tweet.text.trim()) {
      const a = json.tweet.author || {};
      return {
        data: {
          text: json.tweet.text,
          author: typeof a.name === "string" && a.name ? a.name : user,
          handle: typeof a.screen_name === "string" && a.screen_name ? a.screen_name : user
        },
        kind: "not_found"
      };
    } else if (status >= 200 && status < 300) sawNotFound = true;
  } catch {
  }
  try {
    const url = `https://publish.twitter.com/oembed?url=${encodeURIComponent(canonical)}`;
    const { status, json } = await fetchJson(url, 12e3, {
      "User-Agent": "Mozilla/5.0 (compatible; XCommentBotDashboard/2.0)"
    });
    if (status === 404) sawNotFound = true;
    else if (json && typeof json.html === "string" && json.html) {
      const txt = textFromOembedHtml(json.html);
      if (txt) {
        let handle = user;
        if (typeof json.author_url === "string") {
          const mm = json.author_url.match(/(?:x\.com|twitter\.com)\/([A-Za-z0-9_]+)/);
          if (mm && mm[1]) handle = mm[1];
        }
        return {
          data: {
            text: txt,
            author: typeof json.author_name === "string" && json.author_name ? json.author_name : user,
            handle
          },
          kind: "not_found"
        };
      }
      sawNotFound = true;
    }
  } catch {
  }
  return { data: null, kind: sawNotFound ? "not_found" : "network" };
}
const STOP = {
  the: 1,
  a: 1,
  an: 1,
  and: 1,
  or: 1,
  of: 1,
  to: 1,
  in: 1,
  on: 1,
  for: 1,
  with: 1,
  is: 1,
  are: 1,
  was: 1,
  were: 1,
  it: 1,
  its: 1,
  this: 1,
  that: 1,
  these: 1,
  those: 1,
  you: 1,
  your: 1,
  we: 1,
  our: 1,
  they: 1,
  their: 1,
  will: 1,
  now: 1,
  just: 1,
  from: 1,
  at: 1,
  by: 1,
  be: 1,
  been: 1,
  have: 1,
  has: 1,
  had: 1,
  not: 1,
  but: 1,
  all: 1,
  can: 1,
  how: 1,
  what: 1,
  when: 1,
  who: 1,
  here: 1,
  there: 1,
  into: 1,
  about: 1,
  over: 1,
  after: 1,
  before: 1,
  more: 1,
  most: 1,
  new: 1,
  get: 1,
  got: 1,
  one: 1,
  two: 1,
  day: 1,
  days: 1,
  https: 1,
  http: 1,
  com: 1,
  rt: 1,
  via: 1,
  amp: 1,
  join: 1,
  us: 1
};
function keywords(text) {
  const cleaned = String(text || "").replace(/https?:\/\/\S+/g, " ").replace(/[@#]/g, " ");
  const raw = cleaned.match(/[A-Za-z][A-Za-z0-9]{2,}/g) || [];
  const score = {};
  const order = [];
  raw.forEach((w, i) => {
    const lw = w.toLowerCase();
    if (STOP[lw]) return;
    if (!score[lw]) {
      score[lw] = { w, s: 0, first: i };
      order.push(lw);
    }
    const entry = score[lw];
    if (!entry) return;
    entry.s += 1;
    if (/^[A-Z]/.test(w) && i > 0) entry.s += 0.6;
    if (w.length >= 6) entry.s += 0.3;
  });
  order.sort((a, b) => {
    const sa = score[a];
    const sb = score[b];
    if (!sa || !sb) return 0;
    return sb.s - sa.s || sa.first - sb.first;
  });
  return order.slice(0, 3).map((k) => score[k]?.w).filter((w) => typeof w === "string");
}
function category(text) {
  const t = " " + String(text || "").toLowerCase() + " ";
  if (/(airdrop|giveaway|whitelist|mint|claim|reward|drop\b|free )/.test(t)) return "reward";
  if (/(launch|live now|announcing|introducing|released|mainnet|testnet)/.test(t)) return "launch";
  if (/(event|breakpoint|conference|meetup|summit|booth)/.test(t)) return "event";
  if (/(price|pump|ath|chart|market|trading|bullish|bearish)/.test(t)) return "market";
  if (/(update|upgrade|feature|version|fix|improved)/.test(t)) return "update";
  if (/(thank|congrat|milestone|followers|community)/.test(t)) return "thanks";
  return "general";
}
const TEMPLATES = {
  friendly: {
    reward: ["Joining this {k} drop before it closes", "Where do I sign up for {k}", "{k} rewards like this never last long", "Count me in for the {k} drop"],
    launch: ["Been waiting for {k} to go live", "{k} launch day is finally here", "Okay {k} going live changes everything", "Welcome aboard {k} and team"],
    event: ["Saving my spot for the {k} event", "Who else is heading to {k}", "{k} event lineup keeps getting better", "See you all at {k} soon"],
    market: ["{k} chart is getting spicy now", "Eyes on {k} all day today", "Something is brewing with {k} lately", "Holding my {k} position a little tighter"],
    update: ["Trying the new {k} update right now", "{k} keeps shipping week after week", "Noticed the {k} changes right away", "Big improvement from the {k} team"],
    thanks: ["{k} community energy is unmatched honestly", "Proud to be part of {k}", "Moments like this define the {k} community", "Cheers to everyone building {k} daily"],
    general: ["{k} take is spot on here", "Okay the {k} point deserves attention", "Been thinking about {k} all morning", "More people should read about {k}"]
  },
  impressed: {
    reward: ["Wow {k} rewards are bigger than expected", "{k} drop size caught me off guard", "Did not expect {k} rewards this big", "Generous move from the {k} team"],
    launch: ["Wow {k} launch looks incredibly polished", "{k} debut feels bigger than expected", "Serious craftsmanship behind the {k} launch", "Few launches land like {k} did"],
    event: ["Wow the {k} event scale is huge", "{k} lineup is stacked with quality", "Serious planning behind the {k} event", "Few events pull crowds like {k}"],
    market: ["Wow {k} momentum is hard to ignore", "{k} strength keeps surprising everyone lately", "Serious conviction from {k} holders today", "Few charts look stronger than {k}"],
    update: ["Wow the {k} upgrade feels premium", "{k} polish really shows the effort", "Serious leap forward for {k} users", "Few updates land this clean"],
    thanks: ["Wow {k} growth story keeps inspiring", "{k} milestone feels completely well deserved", "Serious consistency behind the {k} journey", "Few communities build like {k} does"],
    general: ["Wow the {k} insight is top tier", "{k} breakdown made everything click instantly", "Serious clarity in the {k} post", "Bookmarking the {k} breakdown for later"]
  },
  curious: {
    reward: ["How long does the {k} window stay open", "Who else already joined the {k} drop", "What are the {k} eligibility rules exactly", "Any deadline on these {k} rewards yet"],
    launch: ["What does {k} unlock after launch day", "How big can {k} grow from here", "Which {k} feature should I try first", "What comes next on the {k} roadmap"],
    event: ["Who is attending the {k} event then", "What gets announced at {k} first", "How does the online {k} side work", "Any livestream planned for {k} fans"],
    market: ["Where does {k} head after this move", "Can {k} hold this level tomorrow", "What is driving the {k} momentum lately", "How are traders reading {k} right now"],
    update: ["How does the {k} change perform live", "What {k} feature comes next now", "Any early feedback on {k} yet", "How big does the {k} improvement feel"],
    thanks: ["What milestone is {k} chasing next", "How far can the {k} community go", "What powered the {k} growth this year", "Any celebration planned by the {k} team"],
    general: ["How do others see the {k} angle", "What inspired the {k} take originally", "Where does the {k} discussion go next", "Anyone else thinking about {k} today"]
  },
  supportive: {
    reward: ["Fully backing the {k} drop for everyone", "{k} chance deserves way more eyes", "Sharing the {k} reward news everywhere", "Everyone should hear about {k} rewards"],
    launch: ["Fully behind {k} from day one", "Backing {k} all the way here", "{k} team deserves real support today", "Standing with {k} through this launch"],
    event: ["Supporting the {k} event however possible", "{k} event deserves a packed house", "Backing the {k} team for this", "Hoping {k} gets huge community turnout"],
    market: ["Standing with {k} holders through this", "{k} conviction deserves real respect", "Backing {k} long term through cycles", "Patience from the {k} community will pay"],
    update: ["{k} work deserves more recognition", "Supporting the {k} builders shipping consistently", "Effort behind {k} clearly shows dedication", "Backing teams like {k} every time"],
    thanks: ["{k} community deserves all the praise", "Proud to stand with {k} always", "{k} milestone belongs to everyone involved", "Supporting {k} today tomorrow and beyond"],
    general: ["Fully agree with the {k} perspective", "{k} message deserves to spread wider", "Standing behind the {k} take completely", "More voices like {k} needed daily"]
  },
  excited: {
    reward: ["Count me in for {k} rewards", "Wow {k} drop has me buzzing", "Signed up for {k} within minutes", "Everyone is talking about {k} rewards"],
    launch: ["Finally {k} launch day is here", "Wow {k} going live feels electric", "Been counting days until {k} launches", "Cannot wait to try {k} myself"],
    event: ["Counting days until the {k} event", "Wow {k} event will be unforgettable", "So hyped for everything {k} planned", "Packing my bags for {k} already"],
    market: ["Wow {k} action has me locked in", "{k} energy is contagious today", "Locked in on {k} making moves", "Nobody is sleeping on {k} now"],
    update: ["Wow {k} update made everything better", "Testing the new {k} version tonight", "{k} release has me genuinely buzzing", "Christmas came early for {k} users"],
    thanks: ["Wow {k} celebration energy is contagious", "Seeing {k} hit this milestone rocks", "Best news today comes from {k}", "{k} community deserves this joyful moment"],
    general: ["Wow {k} post boosted my mood", "Feeling energized after reading about {k}", "{k} moment feels special today", "Best thing on my feed is {k}"]
  }
};
const NOKEY = {
  friendly: ["Good energy in this post honestly", "Updates like this make my day", "Okay this is worth sharing widely", "Been smiling since reading this post"],
  impressed: ["Wow the effort here really shows", "Seriously impressive work from everyone involved", "Bookmarking this one for later today", "Few posts land this well"],
  curious: ["How does everyone else see this", "Wondering what happens next with this", "Anyone else curious about the details", "What comes after this announcement exactly"],
  supportive: ["Fully supporting this all the way", "Everyone should get behind this effort", "Standing with you on this one", "Sharing this so more people see"],
  excited: ["Wow this just made my day", "Energy around this is absolutely contagious", "Been waiting for news like this", "Cannot stop thinking about this one"]
};
function hashCode(s) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = h * 31 + s.charCodeAt(i) | 0;
  return Math.abs(h);
}
function generateLocal(text, tone, maxWords, seed) {
  const kws = keywords(text);
  const cat = category(text);
  const byTone = TEMPLATES[tone] || TEMPLATES.friendly;
  const pool = byTone[cat] || byTone["general"] || TEMPLATES.friendly["general"];
  const base = hashCode(text || "post");
  const kw = kws[0] || "";
  let out = "";
  if (kw) {
    const start = (base + seed * 7) % pool.length;
    for (let i = 0; i < pool.length; i++) {
      const rendered = (pool[(start + i) % pool.length] || "").replace("{k}", kw);
      if (!out) out = rendered;
      if (!bannedOpening(rendered)) {
        out = rendered;
        break;
      }
    }
  } else {
    const np = NOKEY[tone] || NOKEY.friendly;
    const start = (base + seed * 3) % np.length;
    for (let i = 0; i < np.length; i++) {
      const rendered = np[(start + i) % np.length] || "";
      if (!out) out = rendered;
      if (!bannedOpening(rendered)) {
        out = rendered;
        break;
      }
    }
  }
  let cleaned = cleanComment(out, maxWords);
  if (cleanWords(cleaned).length < 3) {
    cleaned = cleanComment("Okay this deserves way more attention today", maxWords);
  }
  return cleaned;
}
const PROVIDER_CONFIG = {
  groq: {
    endpoint: "https://api.groq.com/openai/v1/chat/completions",
    model: "openai/gpt-oss-120b",
    maxTokens: 500,
    reasoningEffort: "low"
  },
  openai: {
    endpoint: "https://api.openai.com/v1/chat/completions",
    model: "gpt-4o-mini",
    maxTokens: 60
  }
};
const TONE_NAMES = {
  friendly: "friendly and warm",
  impressed: "genuinely impressed",
  curious: "curious and thoughtful",
  supportive: "supportive and encouraging",
  excited: "excited and energetic"
};
function aiSystemPrompt(tone, maxWords, stricter, avoidOpening) {
  return "You write short replies to posts on X (Twitter) on behalf of a real person. Write exactly ONE reply. React to the SPECIFIC substance of the post: reference a concrete detail, number, name, event or claim from it, so the reply clearly could not fit any other post. Never write generic praise such as great post, amazing, love this, well said or awesome content. Sound like a casual real person with a genuine reaction, a small personal take, or a natural follow-up question. CRITICAL opening rule: NEVER start the reply with This, That, Really, Glad, Watching, Just, Love, Great, Amazing, Honestly or Nice. Openings must vary and fit the post: start with a verb (Joining this one today), a short reaction (Wow, Hmm, No way), a question (Where do I sign up), the topic itself (Solana season is loading), or a casual fragment. Never use the same opening structure twice in a row; vary the sentence shape every time. Match the language of the post. Keep it natural and short. Tone: " + (TONE_NAMES[tone] || "friendly") + ". Hard rules: at most " + maxWords + " words, only plain words and spaces, no punctuation at all, no emoji, no hashtags, no mentions, no quotation marks." + (stricter ? " Your previous try was too long, so be noticeably shorter this time." : "") + (avoidOpening ? " Do not start with the word " + avoidOpening + " this time; open completely differently." : "") + " Output ONLY the reply text, nothing else.";
}
/** One AI call. cfg is the provider's endpoint config — built-ins come
    from PROVIDER_CONFIG, custom providers from the { baseUrl, model }
    the client sends with the call (the key is never stored server-side).
    Returns the raw model text, or null when the call failed. */
async function aiOnce(cfg, text, tone, maxWords, seed, apiKey, stricter, avoidOpening) {
  const user = "Post:\n" + String(text).slice(0, 900) + "\n\nVariation number " + (seed + 1) + " \u2014 pick a fresh angle and a different opening than a typical reply.";
  const ctrl = new AbortController();
  const to = setTimeout(() => ctrl.abort(), 2e4);
  try {
    const r = await fetch(cfg.endpoint, {
      method: "POST",
      signal: ctrl.signal,
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + apiKey
      },
      body: JSON.stringify({
        model: cfg.model,
        temperature: avoidOpening ? 1.05 : 0.9,
        max_tokens: cfg.maxTokens,
        ...cfg.reasoningEffort ? { reasoning_effort: cfg.reasoningEffort } : {},
        messages: [
          { role: "system", content: aiSystemPrompt(tone, maxWords, stricter, avoidOpening) },
          { role: "user", content: user }
        ]
      })
    });
    if (!r.ok) return null;
    const j = await r.json().catch(() => null);
    const t = j && j.choices && j.choices[0] && j.choices[0].message ? j.choices[0].message.content : "";
    return typeof t === "string" ? t : null;
  } catch {
    return null;
  } finally {
    clearTimeout(to);
  }
}
/** Full AI generation with the same max-10-word rules and the same
    failure fallback (null → the built-in generator) as the built-ins. */
async function generateAi(cfg, text, tone, maxWords, seed, apiKey) {
  const first = await aiOnce(cfg, text, tone, maxWords, seed, apiKey, false);
  if (first === null) return null;
  let words = cleanWords(first);
  if (words.length > maxWords) {
    const second = await aiOnce(cfg, text, tone, maxWords, seed + 11, apiKey, true);
    if (second !== null) {
      const w2 = cleanWords(second);
      if (w2.length >= 3) words = w2;
    }
  }
  const comment = words.slice(0, maxWords).join(" ");
  if (cleanWords(comment).length < 3) return null;
  const banned = bannedOpening(comment);
  if (!banned) return comment;
  const retry = await aiOnce(cfg, text, tone, maxWords, seed + 23, apiKey, false, banned);
  if (retry !== null) {
    const rw = cleanWords(retry);
    if (rw.length >= 3) return rw.slice(0, maxWords).join(" ");
  }
  return comment;
}
/** Resolve the provider for this call. Built-ins come from
    PROVIDER_CONFIG; a custom provider ("custom:<id>") is a generic
    OpenAI-compatible POST to {baseUrl}/chat/completions with the
    {model} the client sends — the key is sent by the client only for
    this call and is never stored server-side. Anything unknown, or a
    custom provider without a valid baseUrl/model, falls back to Groq
    (and then to the built-in generator when no key/call works). */
function resolveProviderConfig(args) {
  const provider = typeof args.provider === "string" ? args.provider : "groq";
  if (provider === "groq" || provider === "openai") {
    return { cfg: PROVIDER_CONFIG[provider], source: provider };
  }
  if (provider.startsWith("custom:")) {
    const custom = args.custom || {};
    const baseUrl =
      typeof custom.baseUrl === "string" ? custom.baseUrl.trim().replace(/\/+$/, "") : "";
    const model = typeof custom.model === "string" ? custom.model.trim() : "";
    if (/^https?:\/\/.+/.test(baseUrl) && model) {
      return {
        cfg: { endpoint: baseUrl + "/chat/completions", model, maxTokens: 60 },
        source: "custom",
      };
    }
  }
  return { cfg: PROVIDER_CONFIG.groq, source: "groq" };
}
const TONE_SET = new Set(TONES);
async function readTweetHandler(url) {
  if (typeof url !== "string" || !url || url.length > 500) {
    return { ok: false, text: "", author: "", handle: "", errorKind: "bad_link" };
  }
  const parsed = parseStatusLink(url);
  if (!parsed) {
    return { ok: false, text: "", author: "", handle: "", errorKind: "bad_link" };
  }
  const { data, kind } = await readTweetServer(parsed.user, parsed.id);
  if (!data) {
    return { ok: false, text: "", author: parsed.user, handle: parsed.user, errorKind: kind };
  }
  return { ok: true, text: data.text, author: data.author, handle: data.handle, errorKind: "none" };
}
async function generateCommentHandler(args) {
  const a = args || {};
  const text = typeof a.text === "string" ? a.text : "";
  if (!text || text.length > 4e3) return { comment: "", source: "local" };
  const tone = TONE_SET.has(a.tone) ? a.tone : "friendly";
  let maxWords = Number.isInteger(a.maxWords) ? a.maxWords : 10;
  maxWords = Math.min(10, Math.max(1, maxWords));
  let seed = Number.isInteger(a.seed) ? a.seed : 0;
  seed = Math.min(1e4, Math.max(0, seed));
  const key = typeof a.apiKey === "string" ? a.apiKey.trim() : "";
  const provider = typeof a.provider === "string" ? a.provider : "groq";
  if (provider !== "builtin" && key) {
    const { cfg, source } = resolveProviderConfig(a);
    const ai = await generateAi(cfg, text, tone, maxWords, seed, key);
    if (ai) return { comment: ai, source };
  }
  return { comment: generateLocal(text, tone, maxWords, seed), source: "local" };
}
export {
  generateCommentHandler,
  readTweetHandler
};
