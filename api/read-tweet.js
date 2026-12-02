// Vercel serverless function: POST /api/read-tweet
import { readTweetHandler } from "../lib/server-lib.js";

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ ok: false, error: "method not allowed" });
  }
  const out = await readTweetHandler(req.body?.url);
  return res.status(200).json(out);
}
