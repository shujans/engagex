// Vercel serverless function: POST /api/generate-comment
import { generateCommentHandler } from "../lib/server-lib.js";

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ ok: false, error: "method not allowed" });
  }
  const out = await generateCommentHandler(req.body || {});
  return res.status(200).json(out);
}
