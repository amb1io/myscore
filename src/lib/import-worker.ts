import type { RecognizeProgress, RecognizeResult } from "./omr-engine";

interface Pending {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  onProgress?: (progress: RecognizeProgress) => void;
}

let worker: Worker | null = null;
let nextId = 1;
const pending = new Map<number, Pending>();

function getWorker(): Worker {
  if (worker) return worker;
  worker = new Worker(new URL("../workers/import.worker.ts", import.meta.url), { type: "module" });
  worker.onmessage = (event: MessageEvent<{ id: number; type: string; pages?: ArrayBuffer[]; result?: RecognizeResult; progress?: RecognizeProgress; message?: string }>) => {
    const job = pending.get(event.data.id);
    if (!job) return;
    if (event.data.type === "progress" && event.data.progress) {
      job.onProgress?.(event.data.progress);
      return;
    }
    pending.delete(event.data.id);
    if (event.data.type === "error") {
      job.reject(new Error(event.data.message || "worker failed"));
      return;
    }
    job.resolve(event.data);
  };
  worker.onerror = (event) => {
    for (const job of pending.values()) job.reject(new Error(event.message || "worker failed"));
    pending.clear();
    worker?.terminate();
    worker = null;
  };
  return worker;
}

function request<T>(payload: Record<string, unknown>, transfer: Transferable[], onProgress?: (progress: RecognizeProgress) => void): Promise<T> {
  const id = nextId++;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve: (value) => resolve(value as T), reject, onProgress });
    getWorker().postMessage({ ...payload, id }, transfer);
  });
}

export async function rasterizeImport(file: Blob, kind: "pdf" | "image"): Promise<Blob[]> {
  const bytes = await file.arrayBuffer();
  const response = await request<{ pages: ArrayBuffer[] }>({ type: "rasterize", kind, bytes, mime: file.type }, [bytes]);
  return response.pages.map((page) => new Blob([page], { type: "image/png" }));
}

export async function recognizeImport(page: Blob, onProgress: (progress: RecognizeProgress) => void): Promise<RecognizeResult> {
  const bytes = await page.arrayBuffer();
  const response = await request<{ result: RecognizeResult }>({ type: "recognize", bytes, mime: page.type || "image/png" }, [bytes], onProgress);
  return response.result;
}
