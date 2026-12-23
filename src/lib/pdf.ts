import { rasterizeImport } from "./import-worker";
import { blobToDataUrl } from "./pdf-data";

export { blobToDataUrl };

export async function rasterizePdf(file: Blob): Promise<Blob[]> {
  return rasterizeImport(file, "pdf");
}

export async function imageFileToPng(file: Blob): Promise<Blob> {
  const pages = await rasterizeImport(file, "image");
  return pages[0] || file;
}
