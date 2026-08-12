import { createServer } from "node:http";
import { extname, join, normalize, resolve } from "node:path";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { MoonRepository } from "./db.js";

const PUBLIC_DIR = resolve(fileURLToPath(new URL("../public/", import.meta.url)));
const MIME = { ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".svg": "image/svg+xml" };

export function createMoonServer({ repository = new MoonRepository() } = {}) {
  const sendJson = (response, status, payload) => {
    response.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
    response.end(JSON.stringify(payload));
  };

  const readJson = async (request) => {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    if (!chunks.length) return {};
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  };

  const serveStatic = async (pathname, response) => {
    const requested = pathname === "/" ? "index.html" : pathname.slice(1);
    const safePath = normalize(requested).replace(/^(\.\.(\/|\\|$))+/, "");
    const filename = join(PUBLIC_DIR, safePath);
    if (!filename.startsWith(PUBLIC_DIR)) return false;
    try {
      const file = await readFile(filename);
      response.writeHead(200, { "content-type": MIME[extname(filename)] || "application/octet-stream" });
      response.end(file);
      return true;
    } catch {
      return false;
    }
  };

  return createServer(async (request, response) => {
    const url = new URL(request.url, "http://localhost");
    try {
      if (request.method === "GET" && url.pathname === "/api/health") return sendJson(response, 200, { ok: true });
      if (request.method === "GET" && url.pathname === "/api/state") return sendJson(response, 200, repository.state());
      if (request.method === "GET" && url.pathname === "/api/mission-preview") {
        return sendJson(response, 200, repository.preview(Number(url.searchParams.get("orderId")), Number(url.searchParams.get("roverId"))));
      }
      if (request.method === "POST" && url.pathname === "/api/deliveries") {
        const body = await readJson(request);
        return sendJson(response, 201, repository.dispatch(Number(body.orderId), Number(body.roverId)));
      }
      if (request.method === "POST" && url.pathname === "/api/advance-day") return sendJson(response, 200, repository.advanceDay());
      if (request.method === "POST" && url.pathname === "/api/reset") return sendJson(response, 200, repository.reset());
      if (request.method === "GET" && await serveStatic(url.pathname, response)) return;
      sendJson(response, 404, { error: "Маршрут не найден" });
    } catch (error) {
      sendJson(response, error.status || 500, { error: error.message || "Внутренняя ошибка", details: error.details });
    }
  });
}

const isMainModule = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMainModule) {
  const port = Number(process.env.PORT || 4173);
  const server = createMoonServer({ repository: new MoonRepository(process.env.MOON_DB || undefined) });
  server.listen(port, "127.0.0.1", () => {
    console.log(`Moon Courier Control online at http://127.0.0.1:${port}`);
  });
}
