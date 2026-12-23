interface Pending {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
}

let worker: Worker | null = null;
let nextId = 1;
const pending = new Map<number, Pending>();

function getWorker(): Worker {
  if (worker) return worker;
  worker = new Worker(new URL("../workers/verovio.worker.ts", import.meta.url), { type: "module" });
  worker.onmessage = (event: MessageEvent<{ id: number; type: string; message?: string }>) => {
    const job = pending.get(event.data.id);
    if (!job) return;
    pending.delete(event.data.id);
    if (event.data.type === "error") job.reject(new Error(event.data.message || "verovio worker failed"));
    else job.resolve(event.data);
  };
  worker.onerror = (event) => {
    for (const job of pending.values()) job.reject(new Error(event.message || "verovio worker failed"));
    pending.clear();
    worker?.terminate();
    worker = null;
  };
  return worker;
}

function request<T>(payload: Record<string, unknown>): Promise<T> {
  const id = nextId++;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve: (value) => resolve(value as T), reject });
    getWorker().postMessage({ ...payload, id });
  });
}

export async function renderScore(musicXml: string, pageWidth: number, pageHeight: number, scale: number) {
  return request<{ pages: string[]; timemap: Array<Record<string, unknown>>; version: string }>({
    type: "render",
    musicXml,
    pageWidth,
    pageHeight,
    scale,
  });
}

export async function elementsAtTime(timestamp: number) {
  return request<{ elements: { notes?: string[]; rests?: string[]; chords?: string[]; page?: number; measure?: string } }>({
    type: "elementsAtTime",
    timestamp,
  });
}

export async function renderMidiInWorker(musicXml: string): Promise<Uint8Array> {
  const response = await request<{ midi: string }>({ type: "midi", musicXml });
  const binary = atob(response.midi);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export async function timemapInWorker(musicXml: string) {
  const response = await request<{ timemap: Array<{ tstamp: number; on?: string[]; off?: string[] }> }>({
    type: "timemap",
    musicXml,
  });
  return response.timemap;
}
