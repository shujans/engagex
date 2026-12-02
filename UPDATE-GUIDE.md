# X Comment Bot Dashboard — আপডেট গাইড (মার্জড অ্যাপ)

**ভার্সন:** 2026-12-02 — ড্যাশবোর্ড + Engagement Schedule এক অ্যাপে মার্জ করা হয়েছে
**এই ZIP-এ যা আছে:** কমেন্ট বানানো, লিংক এনালাইজার, আর সময়সূচী (Schedule + Distribution) — সব একসাথে।

---

## ১. অ্যাপে কী কী আছে

ট্যাব তিনটা:

| ট্যাব | কাজ |
|---|---|
| কমেন্ট বানাও | X পোস্টের লিংক দিলে সর্বোচ্চ ১০ শব্দের কমেন্ট বানায় (Groq AI / বিল্ট-ইন জেনারেটর), ২০টা করে ব্যাচে |
| লিংক এনালাইজার | ফার্মিং গ্রুপের লিংক পেস্ট করলে ডুপ্লিকেট বাদ দেয়, গ্রুপ/সেশন অনুযায়ী হিসাব দেয়, কমেন্টে পাঠায় |
| সময়সূচী (নতুন) | দৈনিক এনগেজমেন্ট সিডিউল — Schedule ভিউ (৪ সেশন, প্রতি গ্রুপে চেকলিস্ট) আর Distribution ভিউ (লিংক বণ্টন) |

সেশন ট্যাগিং এখন প্রতিটা গ্রুপের নিজের সময় অনুযায়ী হয় (Mindshare Hub, Milon, Baki, HIGH POTENTIAL, ENGAGE PRO, X Growth Squad, Engage-Orbit, SPARK CIRCLE, Degen creators)। UI-তে সেশন সিলেক্টর নেই — সেশন ব্যাকএন্ডে নিজে থেকেই ঠিক হয়।

---

## ২. GitHub রিপো আপডেট করার নিয়ম

এই ZIP-টা তোমার **x-comment** রিপোর নতুন ভার্সন। Netlify ওই রিপো থেকেই সাইট বানায়।

### সহজ উপায় (সুপারিশ করা হয়) — সব ফাইল বদলে দাও

1. GitHub-এ গিয়ে **x-comment** রিপো খোলো।
2. রিপোর সব ফাইল মুছে দাও (বা নতুন করে আপলোড করার সময় পুরনোগুলো replace করো)।
3. এই ZIP-টা আনজিপ করে ভিতরের **সব ফাইল আর ফোল্ডার** (client, api, lib, netlify, server.mjs, package.json, netlify.toml, README.md, UPDATE-GUIDE.md সহ) রিপোতে আপলোড করো।
4. Commit করো (`main` ব্রাঞ্চে)। কমিট মেসেজে লিখতে পারো: `Merge schedule app into dashboard`।
5. Netlify নিজে থেকেই নতুন ডিপ্লয় শুরু করবে — ১–২ মিনিট অপেক্ষা করো।

### শুধু বদলানো ফাইল আপডেট করতে চাইলে

এই ফাইলগুলো নতুন/বদলানো হয়েছে — শুধু এগুলো আপলোড/রিপ্লেস করলেই হবে:

- **নতুন:** `client/src/ScheduleTab.tsx`, `client/src/scheduleLogic.ts`
- **নতুন (লগইন):** `client/src/AuthPage.tsx`, `client/src/authLogic.ts`, `client/src/supabaseClient.ts`, `supabase/schema.sql`, `.env.example`
- **বদলানো:** `client/src/App.tsx`, `client/src/theme.css`, `client/src/analyzerLogic.ts`, `client/src/LinkAnalyzer.tsx`, `package.json`, `package-lock.json` (Supabase প্যাকেজ যোগ হয়েছে), `README.md`, `UPDATE-GUIDE.md`
- বাকি সব ফাইল আগের মতোই আছে (বদলাতে হবে না)।

> ⚠️ `node_modules`, `dist`, `.git` — এগুলো কখনো রিপোতে আপলোড করবে না। ZIP-এ এগুলো নেই।

---

## ৩. ডিপ্লয় হয়েছে কিনা যাচাই করো

1. Netlify ড্যাশবোর্ডে গিয়ে **x-comment** সাইটের Deploy log দেখো — `Published` লেখা থাকলে হয়েছে।
2. https://6af87a033466fe4d0d2435b6--x-comment.netlify.app/ খোলো (বা তোমার সাইটের ঠিকানা)।
3. তিনটা ট্যাব দেখা যাচ্ছে কিনা দেখো: **কমেন্ট বানাও / লিংক এনালাইজার / সময়সূচী**।
4. সময়সূচী ট্যাবে গিয়ে Schedule আর Distribution — দুটো সাব-ট্যাবই দেখা যাচ্ছে কিনা দেখো।

সাইট আপডেট না দেখালে ব্রাউজারে **হার্ড রিফ্রেশ** করো (Ctrl + Shift + R)।

---

## ৪. scheduledh.netlify.app নিয়ে কী করবে

সময়সূচী এখন এই অ্যাপেরই অংশ, তাই আলাদা **scheduledh.netlify.app** সাইটটা আর দরকার নেই। চাইলে Netlify থেকে ওই সাইটটা ডিলিট করে দিতে পারো, বা ব্যাকআপ হিসেবে রেখে দিতে পারো — দুটোই ঠিক আছে।

> ⚠️ **একটা জরুরি কথা:** সিডিউলের ডেটা (আজকের চেকলিস্ট, বণ্টনের প্ল্যান) ব্রাউজারে সাইটের ঠিকানা অনুযায়ী সেভ থাকে। তাই **scheduledh.netlify.app-এ সেভ করা আজকের ডেটা x-comment সাইটে দেখা যাবে না** — মার্জ করা অ্যাপে সময়সূচী ট্যাবটা নতুন করে শুরু হবে। আপডেট করার আগে আজকের কাজ ওই পুরনো সাইটে শেষ করে নাও, অথবা নতুন সাইটে চেকলিস্টটা আবার বসিয়ে নাও।

---

## ৫. Groq API Key

- API Key রিপোতে থাকে না, ব্রাউজারে সেভ থাকে। তাই রিপো আপডেট করলে Key মুছবে না — একই ব্রাউজারে, একই সাইটে আগের মতোই কাজ করবে।
- নতুন ডিভাইসে বা ব্রাউজারের ডেটা মুছে ফেললে Key আবার বসাতে হবে (ড্যাশবোর্ডের সেটিংস থেকে)।

---

## ৬. ফাইল তালিকা (ZIP-এ যা যা আছে)

```
client/index.html
client/src/App.tsx
client/src/AuthPage.tsx            ← নতুন (লগইন/রেজিস্টার পেজ)
client/src/authLogic.ts            ← নতুন (ইউজারনেমের লজিক)
client/src/supabaseClient.ts       ← নতুন (Supabase সংযোগ)
client/src/LinkAnalyzer.tsx
client/src/ScheduleTab.tsx          ← নতুন (সময়সূচী ট্যাব)
client/src/analyzerLogic.ts
client/src/scheduleLogic.ts        ← নতুন (সিডিউলের লজিক)
client/src/api.ts
client/src/main.tsx
client/src/theme.css
client/src/globals.d.ts
client/src/assets/dhakacrypto-logo.png
supabase/schema.sql                ← নতুন (Supabase টেবিল আর নিয়ম)
.env.example                       ← নতুন (env var-এর নমুনা)
api/generate-comment.js
api/read-tweet.js
lib/server-lib.js
netlify/functions/generate-comment.js
netlify/functions/read-tweet.js
netlify.toml
server.mjs
package.json
package-lock.json
vite.config.ts
vercel.json
.gitignore
README.md
UPDATE-GUIDE.md                    ← এই ফাইল
```

---

## ৮. লগইন আর অনুমোদন (নতুন)

এখন অনেক মানুষ অ্যাপটা ব্যবহার করবে, তাই **লগইন আর অনুমোদন** যোগ করা হয়েছে (Supabase দিয়ে, ফ্রি)। শুধু তারাই ঢুকতে পারবে যারা রেজিস্টার করেছে আর তুমি অনুমোদন দিয়েছো।

**সেটআপের ধাপ:**

1. **Supabase-এ ফ্রি প্রোজেক্ট বানাও** — https://supabase.com এ গিয়ে New Project। পাসওয়ার্ডটা নিজের কাছে রাখো।
2. **SQL চালাও** — Supabase ড্যাশবোর্ডে **SQL Editor → New query** খুলে ZIP-এর `supabase/schema.sql` ফাইলের পুরো লেখা পেস্ট করে **Run** চাপো। এতে `profiles` টেবিল, সিকিউরিটি নিয়ম আর নতুন ইউজারের প্রোফাইল বানানোর ট্রিগার তৈরি হবে।
3. **ইমেইল কনফার্ম বন্ধ করো** — **Authentication → Sign In / Providers → Email** এ গিয়ে **"Confirm email" বন্ধ** করো। তাহলে রেজিস্টারের পর সাথে সাথে লগইন করা যাবে, ইমেইলের লিংকে ক্লিক করতে হবে না।
4. **Env var বসাও** — Supabase ড্যাশবোর্ডে **Settings → API** থেকে **Project URL** আর **anon public key** নাও। Netlify-তে **Site settings → Environment variables** (Vercel-এ **Settings → Environment Variables**) এ গিয়ে দুটো বসাও:
   - `VITE_SUPABASE_URL` = Project URL
   - `VITE_SUPABASE_ANON_KEY` = anon public key
   তারপর **Redeploy** করো (Netlify-তে Deploys → Trigger deploy, Vercel-এ Deployments → Redeploy)।
5. **নিজে রেজিস্টার করো** — সাইট খুলে রেজিস্টার করো (ইমেইল, পাসওয়ার্ড, X ইউজারনেম `dhakacrypto_`)। লগইন হবে না — এটাই স্বাভাবিক, কারণ এখনো অনুমোদন পাওনি।
6. **নিজেকে অনুমোদন দাও** — Supabase ড্যাশবোর্ডে **Table Editor → profiles** খুলে নিজের row-তে ডাবল ক্লিক করে `approved` ঘরে `true` লিখে সেভ করো। এরপর লগইন করো।

**নতুন ইউজার অনুমোদন দিতে:** কেউ রেজিস্টার করলে একইভাবে **Table Editor → profiles**-এ গিয়ে তার row-তে `approved = true` করো। অনুমোদন না দেওয়া পর্যন্ত সে লগইন করতে পারবে না — "অনুমোদনের অপেক্ষায় আছে" লেখা দেখাবে।

**নিজের লিংক বাদ দেওয়া:** প্রত্যেক ইউজার রেজিস্টারের সময় নিজের X ইউজারনেম দেয়। লিংক ফিল্টারিংয়ের সময় তার নিজের ইউজারনেমের লিংক বাদ দেওয়া হয় — আগের `@dhakacrypto_` ফিল্টারটা এখন প্রত্যেকের নিজের ইউজারনেম অনুযায়ী চলে। ইউজারনেমের ঘরে ক্লিক করলে একটা ছোট পপআপে এটা বুঝিয়ে দেওয়া হয়।

**Supabase সেটআপ না করলে:** অ্যাপ আগের মতোই চলবে — কোনো লগইন লাগবে না, উপরে একটা ছোট নোট দেখাবে যে Supabase বসাতে হবে। লগইন শুধু তখনই চালু হয় যখন দুটো env var বসানো থাকে।

## ৭. সমস্যা হলে

- **সাইটে নতুন ট্যাব দেখা যাচ্ছে না:** Netlify Deploy log-এ `Published` হয়েছে কিনা দেখো; না হলে হার্ড রিফ্রেশ (Ctrl + Shift + R) করো।
- **কমেন্ট বানাতে গিয়ে AI এরর:** Groq Key ঠিক আছে কিনা দেখো; Key না থাকলে বিল্ট-ইন জেনারেটর দিয়ে কমেন্ট বানাবে (সেটা স্বাভাবিক)।
- **সিডিউলের পুরনো ডেটা দেখা যাচ্ছে না:** উপরের ৪ নম্বর পয়েন্ট দেখো — ডেটা সাইটের ঠিকানা অনুযায়ী সেভ থাকে, তাই নতুন সাইটে নতুন করে শুরু হবে।
