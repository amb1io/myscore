import { recognizeImport } from "./import-worker";
import type { RecognizeProgress, RecognizeResult } from "./omr-engine";

export type { RecognizeProgress, RecognizeResult };

export async function recognizePage(
  page: Blob,
  onProgress: (progress: RecognizeProgress) => void,
): Promise<RecognizeResult> {
  return recognizeImport(page, onProgress);
}
