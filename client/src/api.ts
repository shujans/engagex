// Plain fetch client for the standalone server. The dashboard talks to two
// POST endpoints (served by server.mjs locally, or by the Vercel functions
// in api/ when deployed):
//   POST /api/read-tweet        { url }            -> { ok, text, author, handle, errorKind }
//   POST /api/generate-comment  { text, provider, apiKey, custom, tone, maxWords, seed }
//                                                  -> { comment, source }
// provider is "groq" | "openai" | "builtin" | "custom:<id>"; for a custom
// provider, custom carries its OpenAI-compatible { baseUrl, model }.
// The provider API key (Groq / OpenAI / custom) is sent with each request
// and is never stored on the server. Nothing is ever posted to X from here.

export type ReadTweetResponse = {
  ok: boolean;
  text: string;
  author: string;
  handle: string;
  errorKind: "none" | "bad_link" | "not_found" | "network";
};

export type GenerateCommentResponse = {
  comment: string;
  source: "groq" | "openai" | "local" | "custom";
};

export type GenerateCommentArgs = {
  text: string;
  provider: string;
  apiKey?: string;
  custom?: { baseUrl: string; model: string };
  tone: "friendly" | "impressed" | "curious" | "supportive" | "excited";
  maxWords: number;
  seed: number;
};

async function post<T>(path: string, body: unknown): Promise<T> {
  const r = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!r.ok) throw new Error("request failed: " + r.status);
  return (await r.json()) as T;
}

export const api = {
  readTweet: (args: { url: string }) =>
    post<ReadTweetResponse>("/api/read-tweet", args),
  generateComment: (args: GenerateCommentArgs) =>
    post<GenerateCommentResponse>("/api/generate-comment", args),
};
