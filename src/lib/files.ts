const PDF_MAGIC = [0x25, 0x50, 0x44, 0x46];
const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47];
const JPEG_MAGIC = [0xff, 0xd8, 0xff];
const GIF_REJECT = true;

export type AcceptedKind = "pdf" | "image";

export interface FileCheck {
  ok: boolean;
  kind?: AcceptedKind;
  reason?: string;
}

function startsWith(bytes: Uint8Array, magic: number[]): boolean {
  return magic.every((value, index) => bytes[index] === value);
}

function looksLikeWebp(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  );
}

function looksLikeTiff(bytes: Uint8Array): boolean {
  return (
    (bytes[0] === 0x49 && bytes[1] === 0x49 && bytes[2] === 0x2a && bytes[3] === 0x00) ||
    (bytes[0] === 0x4d && bytes[1] === 0x4d && bytes[2] === 0x00 && bytes[3] === 0x2a)
  );
}

function looksLikeHeic(bytes: Uint8Array): boolean {
  if (bytes.length < 12) return false;
  const brand = String.fromCharCode(...bytes.slice(4, 12));
  return brand.includes("ftyp") && /heic|heif|mif1|msf1/i.test(String.fromCharCode(...bytes.slice(8, 16)));
}

export async function inspectImportFile(file: File): Promise<FileCheck> {
  const name = file.name.toLowerCase();
  const blocked = [".musicxml", ".xml", ".mxl", ".mid", ".midi", ".mscz", ".mscx", ".abc", ".gp", ".docx", ".html", ".htm"];
  if (blocked.some((ext) => name.endsWith(ext))) {
    return { ok: false, reason: "rejected" };
  }
  const buffer = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  if (startsWith(buffer, PDF_MAGIC) || name.endsWith(".pdf")) {
    if (!startsWith(buffer, PDF_MAGIC)) return { ok: false, reason: "rejected" };
    return { ok: true, kind: "pdf" };
  }
  const imageExt = [".png", ".jpg", ".jpeg", ".webp", ".tif", ".tiff", ".heic"].some((ext) => name.endsWith(ext));
  const imageMagic =
    startsWith(buffer, PNG_MAGIC) ||
    startsWith(buffer, JPEG_MAGIC) ||
    looksLikeWebp(buffer) ||
    looksLikeTiff(buffer) ||
    looksLikeHeic(buffer);
  if (imageExt || imageMagic) {
    if (!imageMagic && !file.type.startsWith("image/")) return { ok: false, reason: "rejected" };
    return { ok: true, kind: "image" };
  }
  void GIF_REJECT;
  return { ok: false, reason: "rejected" };
}
