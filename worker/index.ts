import { createAuth } from "./auth";
import type { Env } from "./env";
import { SOCIAL_LOGIN } from "./env";
import { recognizeWithWorkersAi } from "./omr";

function json(data: unknown, status = 200): Response {
  return Response.json(data, { status });
}

function now(): string {
  return new Date().toISOString();
}

async function sessionUser(env: Env, request: Request) {
  const auth = createAuth(env, request);
  const session = await auth.api.getSession({ headers: request.headers });
  return session?.user ?? null;
}

function libraryKey(userId: string, scoreId: string, name: string): string {
  return `${userId}/${scoreId}/${name}`;
}

async function handleApi(env: Env, request: Request): Promise<Response> {
  const url = new URL(request.url);

  if (url.pathname.startsWith("/api/auth")) {
    return createAuth(env, request).handler(request);
  }

  if (url.pathname === "/api/config") {
    return json({
      social: SOCIAL_LOGIN,
      sourceUrl: env.SOURCE_URL,
      importAccept: [".pdf", ".png", ".jpg", ".jpeg", ".webp", ".tif", ".tiff", ".heic"],
    });
  }

  const user = await sessionUser(env, request);
  if (!user) return json({ error: "unauthorized" }, 401);

  if (url.pathname === "/api/prefs" && request.method === "GET") {
    const row = await env.DB.prepare("SELECT locale FROM prefs WHERE userId = ?").bind(user.id).first<{ locale: string }>();
    return json({ locale: row?.locale || "pt" });
  }

  if (url.pathname === "/api/prefs" && request.method === "PUT") {
    const body = (await request.json()) as { locale?: string };
    const locale = body.locale === "en" ? "en" : "pt";
    await env.DB.prepare(
      "INSERT INTO prefs (userId, locale, updatedAt) VALUES (?, ?, ?) ON CONFLICT(userId) DO UPDATE SET locale = excluded.locale, updatedAt = excluded.updatedAt",
    )
      .bind(user.id, locale, now())
      .run();
    return json({ locale });
  }

  if (url.pathname === "/api/scores" && request.method === "GET") {
    const rows = await env.DB.prepare(
      "SELECT id, title, status, sourceKind, sourceName, recognitionEngine, version, createdAt, updatedAt FROM score WHERE userId = ? ORDER BY updatedAt DESC",
    )
      .bind(user.id)
      .all();
    return json({ scores: rows.results ?? [] });
  }

  if (url.pathname === "/api/scores" && request.method === "POST") {
    const body = (await request.json()) as {
      id?: string;
      title?: string;
      sourceKind?: string;
      sourceName?: string;
    };
    const id = body.id || crypto.randomUUID();
    const stamp = now();
    await env.DB.prepare(
      "INSERT INTO score (id, userId, title, status, sourceKind, sourceName, recognitionEngine, version, createdAt, updatedAt) VALUES (?, ?, ?, 'draft', ?, ?, NULL, 1, ?, ?)",
    )
      .bind(id, user.id, body.title || body.sourceName || "Untitled", body.sourceKind || "image", body.sourceName || "upload", stamp, stamp)
      .run();
    return json({ id, version: 1 });
  }

  const scoreMatch = url.pathname.match(/^\/api\/scores\/([^/]+)(?:\/(.*))?$/);
  if (scoreMatch) {
    const scoreId = scoreMatch[1];
    const rest = scoreMatch[2] || "";
    const row = await env.DB.prepare("SELECT * FROM score WHERE id = ? AND userId = ?")
      .bind(scoreId, user.id)
      .first<Record<string, unknown>>();
    if (!row) return json({ error: "not_found" }, 404);

    if (!rest && request.method === "GET") {
      const document = await env.LIBRARY.get(libraryKey(user.id, scoreId, "document.json"));
      const annotations = await env.LIBRARY.get(libraryKey(user.id, scoreId, "annotations.json"));
      return json({
        score: row,
        document: document ? await document.json() : null,
        annotations: annotations ? await annotations.json() : [],
      });
    }

    if (!rest && request.method === "PUT") {
      const body = (await request.json()) as {
        title?: string;
        status?: string;
        recognitionEngine?: string;
        version?: number;
        document?: unknown;
        annotations?: unknown;
        force?: boolean;
      };
      const current = Number(row.version || 1);
      if (!body.force && body.version && body.version !== current) {
        return json({ error: "conflict", version: current, score: row }, 409);
      }
      const next = current + 1;
      await env.DB.prepare(
        "UPDATE score SET title = ?, status = ?, recognitionEngine = ?, version = ?, updatedAt = ? WHERE id = ? AND userId = ?",
      )
        .bind(
          body.title || row.title,
          body.status || row.status,
          body.recognitionEngine || row.recognitionEngine,
          next,
          now(),
          scoreId,
          user.id,
        )
        .run();
      if (body.document !== undefined) {
        await env.LIBRARY.put(libraryKey(user.id, scoreId, "document.json"), JSON.stringify(body.document), {
          httpMetadata: { contentType: "application/json" },
        });
      }
      if (body.annotations !== undefined) {
        await env.LIBRARY.put(libraryKey(user.id, scoreId, "annotations.json"), JSON.stringify(body.annotations), {
          httpMetadata: { contentType: "application/json" },
        });
      }
      return json({ version: next });
    }

    if (rest === "source" && request.method === "PUT") {
      const contentType = request.headers.get("content-type") || "application/octet-stream";
      await env.LIBRARY.put(libraryKey(user.id, scoreId, "source"), request.body, {
        httpMetadata: { contentType },
      });
      return json({ ok: true });
    }

    if (rest === "source" && request.method === "GET") {
      const object = await env.LIBRARY.get(libraryKey(user.id, scoreId, "source"));
      if (!object) return json({ error: "not_found" }, 404);
      return new Response(object.body, {
        headers: { "content-type": object.httpMetadata?.contentType || "application/octet-stream" },
      });
    }

    if (rest === "page" && request.method === "PUT") {
      const page = url.searchParams.get("n") || "1";
      await env.LIBRARY.put(libraryKey(user.id, scoreId, `page-${page}.png`), request.body, {
        httpMetadata: { contentType: "image/png" },
      });
      return json({ ok: true });
    }

    if (rest === "page" && request.method === "GET") {
      const page = url.searchParams.get("n") || "1";
      const object = await env.LIBRARY.get(libraryKey(user.id, scoreId, `page-${page}.png`));
      if (!object) return json({ error: "not_found" }, 404);
      return new Response(object.body, { headers: { "content-type": "image/png" } });
    }
  }

  if (url.pathname === "/api/omr/fallback" && request.method === "POST") {
    const body = (await request.json()) as { imageBase64?: string; mime?: string };
    if (!body.imageBase64) return json({ error: "missing_image" }, 400);
    try {
      const result = await recognizeWithWorkersAi(env, body.imageBase64, body.mime || "image/png");
      return json(result);
    } catch (error) {
      return json(
        {
          ok: false,
          engine: "cloudflare-moondream",
          reason: "engine_failed",
          musicXml: null,
          report: error instanceof Error ? error.message : "Workers AI failed",
        },
        200,
      );
    }
  }

  return json({ error: "not_found" }, 404);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/health") {
      return json({ ok: true, name: "myscore" });
    }

    if (url.pathname === "/source") {
      return Response.redirect(env.SOURCE_URL || "https://github.com/amb1io/myscore", 302);
    }

    if (url.pathname.startsWith("/models/")) {
      const key = decodeURIComponent(url.pathname.slice("/models/".length));
      const object = await env.MODELS.get(key);
      if (!object) return new Response("model not found", { status: 404 });
      const headers = new Headers();
      object.writeHttpMetadata(headers);
      headers.set("etag", object.httpEtag);
      headers.set("cache-control", "public, max-age=31536000, immutable");
      headers.set("cross-origin-resource-policy", "same-origin");
      return new Response(object.body, { headers });
    }

    if (url.pathname.startsWith("/api/")) {
      return handleApi(env, request);
    }

    return env.ASSETS.fetch(request);
  },
};
