import * as pdfjs from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { recognizePage, type RecognizeProgress, type RecognizeResult } from "../lib/omr-engine";

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

interface RasterizeRequest {
  id: number;
  type: "rasterize";
  kind: "pdf" | "image";
  bytes: ArrayBuffer;
  mime: string;
}

interface RecognizeRequest {
  id: number;
  type: "recognize";
  bytes: ArrayBuffer;
  mime: string;
}

type WorkerRequest = RasterizeRequest | RecognizeRequest;

async function canvasToPng(canvas: OffscreenCanvas): Promise<ArrayBuffer> {
  const blob = await canvas.convertToBlob({ type: "image/png" });
  return blob.arrayBuffer();
}

async function imageToPng(bytes: ArrayBuffer, mime: string): Promise<ArrayBuffer> {
  const bitmap = await createImageBitmap(new Blob([bytes], { type: mime || "image/png" }));
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const context = canvas.getContext("2d");
  if (!context) throw new Error("canvas");
  context.drawImage(bitmap, 0, 0);
  bitmap.close();
  return canvasToPng(canvas);
}

async function rasterizePdf(bytes: ArrayBuffer): Promise<ArrayBuffer[]> {
  const pdf = await pdfjs.getDocument({ data: new Uint8Array(bytes) }).promise;
  const pages: ArrayBuffer[] = [];
  for (let i = 1; i <= pdf.numPages; i += 1) {
    const page = await pdf.getPage(i);
    const viewport = page.getViewport({ scale: 2.2 });
    const canvas = new OffscreenCanvas(viewport.width, viewport.height);
    const context = canvas.getContext("2d");
    if (!context) throw new Error("canvas");
    await page.render({ canvasContext: context as unknown as CanvasRenderingContext2D, viewport, canvas: canvas as unknown as HTMLCanvasElement }).promise;
    pages.push(await canvasToPng(canvas));
  }
  return pages;
}

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const message = event.data;
  try {
    if (message.type === "rasterize") {
      const pages =
        message.kind === "pdf" ? await rasterizePdf(message.bytes) : [await imageToPng(message.bytes, message.mime).catch(() => message.bytes)];
      self.postMessage({ id: message.id, type: "rasterize-result", pages }, pages);
      return;
    }
    const page = new Blob([message.bytes], { type: message.mime || "image/png" });
    const result = await recognizePage(page, (progress: RecognizeProgress) => {
      self.postMessage({ id: message.id, type: "progress", progress });
    });
    self.postMessage({ id: message.id, type: "recognize-result", result } satisfies { id: number; type: string; result: RecognizeResult });
  } catch (error) {
    self.postMessage({
      id: message.id,
      type: "error",
      message: error instanceof Error ? error.message : "worker failed",
    });
  }
};
