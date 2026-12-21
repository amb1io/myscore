import type { LocalScore } from "./db";
import { getLocalScore, listLocalScores, putLocalScore } from "./db";

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, { credentials: "include", ...init });
  if (response.status === 409) {
    const body = await response.json();
    throw Object.assign(new Error("conflict"), { conflict: body });
  }
  if (!response.ok) throw new Error(`${response.status}`);
  return response.json() as Promise<T>;
}

export async function pullLibrary(): Promise<void> {
  const remote = await api<{ scores: Array<{ id: string; title: string; status: string; sourceKind: string; sourceName: string; recognitionEngine: string | null; version: number; updatedAt: string }> }>("/api/scores");
  for (const item of remote.scores) {
    const local = await getLocalScore(item.id);
    if (local && local.dirty && local.version !== item.version) continue;
    const detail = await api<{ score: typeof item; document: { musicXml?: string; pages?: string[]; report?: string } | null; annotations: LocalScore["annotations"] }>(
      `/api/scores/${item.id}`,
    );
    await putLocalScore({
      id: item.id,
      title: item.title,
      status: item.status === "reviewed" ? "reviewed" : "draft",
      sourceKind: item.sourceKind === "pdf" ? "pdf" : "image",
      sourceName: item.sourceName,
      recognitionEngine: item.recognitionEngine,
      version: item.version,
      musicXml: detail.document?.musicXml || local?.musicXml || "",
      pages: detail.document?.pages || local?.pages || [],
      annotations: detail.annotations || [],
      report: detail.document?.report || "",
      updatedAt: item.updatedAt,
      dirty: false,
    });
  }
}

export async function pushScore(score: LocalScore): Promise<LocalScore> {
  try {
    await api("/api/scores", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        id: score.id,
        title: score.title,
        sourceKind: score.sourceKind,
        sourceName: score.sourceName,
      }),
    }).catch(() => undefined);
    const saved = await api<{ version: number }>(`/api/scores/${score.id}`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        title: score.title,
        status: score.status,
        recognitionEngine: score.recognitionEngine,
        version: score.version,
        document: { musicXml: score.musicXml, pages: score.pages, report: score.report },
        annotations: score.annotations,
      }),
    });
    const next = { ...score, version: saved.version, dirty: false };
    await putLocalScore(next);
    return next;
  } catch (error) {
    if (error instanceof Error && error.message === "conflict") throw error;
    const dirty = { ...score, dirty: true };
    await putLocalScore(dirty);
    return dirty;
  }
}

export async function syncDirty(): Promise<void> {
  const scores = await listLocalScores();
  for (const score of scores.filter((item) => item.dirty)) {
    await pushScore(score);
  }
}
