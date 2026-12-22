const DB_NAME = "myscore-local";
const STORE = "scores";

export interface LocalScore {
  id: string;
  title: string;
  status: "draft" | "reviewed";
  sourceKind: "pdf" | "image";
  sourceName: string;
  recognitionEngine: string | null;
  version: number;
  musicXml: string;
  pages: string[];
  annotations: AnnotationStroke[];
  report: string;
  updatedAt: string;
  dirty: boolean;
}

export interface AnnotationStroke {
  id: string;
  page: number;
  tool: "pen" | "highlighter" | "text" | "arrow";
  color: string;
  width: number;
  points: { x: number; y: number }[];
  text?: string;
  noteId?: string;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(STORE, { keyPath: "id" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function listLocalScores(): Promise<LocalScore[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readonly");
    const request = tx.objectStore(STORE).getAll();
    request.onsuccess = () => resolve((request.result as LocalScore[]).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)));
    request.onerror = () => reject(request.error);
  });
}

export async function getLocalScore(id: string): Promise<LocalScore | undefined> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readonly");
    const request = tx.objectStore(STORE).get(id);
    request.onsuccess = () => resolve(request.result as LocalScore | undefined);
    request.onerror = () => reject(request.error);
  });
}

export async function putLocalScore(score: LocalScore): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).put(JSON.parse(JSON.stringify(score)) as LocalScore);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function clearLocalScores(): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}
