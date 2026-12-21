import { blobToDataUrl } from "./pdf";

export interface RecognizeProgress {
  stage: string;
  detail?: string;
}

export interface RecognizeResult {
  ok: boolean;
  engine: "homr-rs" | "homr-web" | "cloudflare-moondream" | "none";
  musicXml: string | null;
  reason?: string;
  report?: string;
  usedCloud: boolean;
}

const HOMR_RS_MODELS = {
  segnet: "homr-rs/segnet_308-3296ccd40960f90ca6ab9c035cca945675d30a0f.onnx",
  encoder: "homr-rs/encoder_pytorch_model_617-b37c78a93962ecd3b4d64c17c1e4e9452e695497.onnx",
  decoder: "homr-rs/decoder_pytorch_model_617-b37c78a93962ecd3b4d64c17c1e4e9452e695497.onnx",
  pieces: "homr-rs/staff_pieces_h1-165e413e0edb2d8d2486e2bface8f345e6641ec9.onnx",
  relations: "homr-rs/staff_relations_pdmx2-cc40992a36690003f7ed2bebe197016f19242fa6.onnx",
};

async function fetchModel(path: string): Promise<ArrayBuffer> {
  const response = await fetch(`/models/${path}`);
  if (!response.ok) throw new Error(`model ${path} missing`);
  return response.arrayBuffer();
}

async function pngToBgr(blob: Blob): Promise<{ bgr: Uint8Array; w: number; h: number }> {
  const bitmap = await createImageBitmap(blob);
  const canvas = document.createElement("canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("canvas");
  context.drawImage(bitmap, 0, 0);
  const image = context.getImageData(0, 0, canvas.width, canvas.height);
  bitmap.close();
  const bgr = new Uint8Array(canvas.width * canvas.height * 3);
  for (let i = 0, j = 0; i < image.data.length; i += 4, j += 3) {
    bgr[j] = image.data[i + 2];
    bgr[j + 1] = image.data[i + 1];
    bgr[j + 2] = image.data[i];
  }
  return { bgr, w: canvas.width, h: canvas.height };
}

function readCString(exports: Record<string, Function>, memory: WebAssembly.Memory, ptrName: string, lenName: string): string {
  const ptr = Number(exports[ptrName]());
  const len = Number(exports[lenName]());
  return new TextDecoder().decode(new Uint8Array(memory.buffer, ptr, len));
}

async function recognizeHomrRs(page: Blob, onProgress: (progress: RecognizeProgress) => void): Promise<RecognizeResult> {
  onProgress({ stage: "homr-rs", detail: "wasm" });
  const wasmResponse = await fetch("/omr/myscore_omr.wasm");
  if (!wasmResponse.ok) throw new Error("homr-rs wasm missing");
  const module = await WebAssembly.compile(await wasmResponse.arrayBuffer());
  const instance = await WebAssembly.instantiate(module, {});
  const exports = instance.exports as Record<string, Function> & { memory: WebAssembly.Memory };

  const load = async (exportName: string, path: string) => {
    onProgress({ stage: "homr-rs", detail: path });
    const bytes = new Uint8Array(await fetchModel(path));
    const ptr = Number(exports.myscore_alloc(bytes.length));
    new Uint8Array(exports.memory.buffer, ptr, bytes.length).set(bytes);
    const ok = Number(exports[exportName](ptr, bytes.length));
    exports.myscore_free(ptr, bytes.length);
    if (!ok) throw new Error(readCString(exports, exports.memory, "myscore_err_ptr", "myscore_err_len") || `${exportName} failed`);
  };

  await load("myscore_load_segnet", HOMR_RS_MODELS.segnet);
  await load("myscore_load_encoder", HOMR_RS_MODELS.encoder);
  await load("myscore_load_decoder", HOMR_RS_MODELS.decoder);
  await load("myscore_load_pieces", HOMR_RS_MODELS.pieces);
  await load("myscore_load_relations", HOMR_RS_MODELS.relations);

  onProgress({ stage: "homr-rs", detail: "recognize" });
  const { bgr, w, h } = await pngToBgr(page);
  const ptr = Number(exports.myscore_alloc(bgr.length));
  new Uint8Array(exports.memory.buffer, ptr, bgr.length).set(bgr);
  const ok = Number(exports.myscore_recognize(ptr, w, h));
  exports.myscore_free(ptr, bgr.length);
  if (!ok) {
    const err = readCString(exports, exports.memory, "myscore_err_ptr", "myscore_err_len");
    throw new Error(err || "homr-rs failed");
  }
  const musicXml = readCString(exports, exports.memory, "myscore_out_ptr", "myscore_out_len");
  if (!musicXml.includes("<note")) {
    return { ok: false, engine: "homr-rs", musicXml: null, reason: "not_music", usedCloud: false };
  }
  return { ok: true, engine: "homr-rs", musicXml, usedCloud: false };
}

async function recognizeHomrWeb(page: Blob, onProgress: (progress: RecognizeProgress) => void): Promise<RecognizeResult> {
  onProgress({ stage: "homr-web" });
  const { createRecognizer } = await import("homr-web");
  const recognizer = await createRecognizer({
    baseUrl: "/models/homr-web/",
    wasmPaths: "/models/ort/",
  });
  try {
    const result = await recognizer.recognizePage(page, {
      ocr: false,
      onProgress: ({ stage }) => onProgress({ stage: "homr-web", detail: stage }),
    });
    if (!result.ok || !result.musicXml) {
      return {
        ok: false,
        engine: "homr-web",
        musicXml: null,
        reason: result.error || "engine_failed",
        report: (result.log || []).join("\n"),
        usedCloud: false,
      };
    }
    return { ok: true, engine: "homr-web", musicXml: result.musicXml, usedCloud: false };
  } finally {
    await recognizer.dispose();
  }
}

async function recognizeCloud(page: Blob, onProgress: (progress: RecognizeProgress) => void): Promise<RecognizeResult> {
  onProgress({ stage: "cloud" });
  const dataUrl = await blobToDataUrl(page);
  const imageBase64 = dataUrl.split(",")[1] || "";
  const response = await fetch("/api/omr/fallback", {
    method: "POST",
    credentials: "include",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ imageBase64, mime: "image/png" }),
  });
  const result = (await response.json()) as {
    ok: boolean;
    musicXml: string | null;
    reason?: string;
    report?: string;
  };
  return {
    ok: Boolean(result.ok && result.musicXml),
    engine: "cloudflare-moondream",
    musicXml: result.musicXml,
    reason: result.reason,
    report: result.report,
    usedCloud: true,
  };
}

export async function recognizePage(
  page: Blob,
  onProgress: (progress: RecognizeProgress) => void,
): Promise<RecognizeResult> {
  try {
    const local = await Promise.race([
      recognizeHomrRs(page, onProgress),
      new Promise<RecognizeResult>((_, reject) => {
        setTimeout(() => reject(new Error("homr-rs timeout")), 180000);
      }),
    ]);
    if (local.ok) return local;
  } catch (error) {
    onProgress({ stage: "fallback-web", detail: error instanceof Error ? error.message : "homr-rs failed" });
  }

  try {
    const web = await recognizeHomrWeb(page, onProgress);
    if (web.ok) return web;
    if (web.reason === "not_music") return web;
  } catch (error) {
    onProgress({ stage: "fallback-cloud", detail: error instanceof Error ? error.message : "homr-web failed" });
  }

  try {
    return await recognizeCloud(page, onProgress);
  } catch (error) {
    return {
      ok: false,
      engine: "none",
      musicXml: null,
      reason: error instanceof Error ? error.message : "engine_failed",
      usedCloud: true,
    };
  }
}
