// Standalone Node server for local use: serves the built dashboard (dist/)
// and the two API endpoints. No dependencies — plain node:http.
// Run:  npm run build   (once, builds dist/)
//       npm start       (serves on http://localhost:3001)
// The same endpoints also exist as Vercel serverless functions in api/.

import { createReadStream } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import http from "node:http";
import { extname, join, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { generateCommentHandler, readTweetHandler } from "./lib/server-lib.js";

const __dirname = resolve(fileURLToPath(import.meta.url), "..");
const DIST = join(__dirname, "dist");
const PORT = Number(process.env.PORT || 3001);

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
};

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
  });
  res.end(body);
}

async function readBody(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const raw = Buffer.concat(chunks).toString("utf8");
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

async function serveFile(res, filePath) {
  try {
    const st = await stat(filePath);
    if (!st.isFile()) return false;
    res.writeHead(200, {
      "Content-Type": MIME[extname(filePath).toLowerCase()] || "application/octet-stream",
      "Content-Length": st.size,
    });
    createReadStream(filePath).pipe(res);
    return true;
  } catch {
    return false;
  }
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url || "/", "http://localhost");

    if (req.method === "POST" && url.pathname === "/api/read-tweet") {
      const body = await readBody(req);
      return sendJson(res, 200, await readTweetHandler(body.url));
    }
    if (req.method === "POST" && url.pathname === "/api/generate-comment") {
      const body = await readBody(req);
      return sendJson(res, 200, await generateCommentHandler(body));
    }

    if (req.method === "GET") {
      let path = decodeURIComponent(url.pathname);
      if (path === "/") path = "/index.html";
      const filePath = join(DIST, normalize(path).replace(/^(\.\.[\/\\])+/, ""));
      if (await serveFile(res, filePath)) return;
      // SPA fallback: unknown paths serve the dashboard itself.
      if (await serveFile(res, join(DIST, "index.html"))) return;
    }

    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Not found");
  } catch (err) {
    console.error(err);
    sendJson(res, 500, { ok: false, error: "server error" });
  }
});

server.listen(PORT, () => {
  console.log(`X Comment Bot Dashboard running at http://localhost:${PORT}`);
});
