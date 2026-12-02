// Netlify Function: POST /api/generate-comment (via the /api/* redirect
// in netlify.toml). Same handler as the Vercel function in api/, adapted
// to Netlify's (event, context) format. Reuses lib/server-lib.js.
import { generateCommentHandler } from "../../lib/server-lib.js";

function json(statusCode, obj) {
  return {
    statusCode,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(obj),
  };
}

export async function handler(event) {
  if (event.httpMethod !== "POST") {
    return json(405, { ok: false, error: "method not allowed" });
  }
  let args = {};
  try {
    args = JSON.parse(event.body || "{}");
  } catch {
    args = {};
  }
  const out = await generateCommentHandler(args);
  return json(200, out);
}
