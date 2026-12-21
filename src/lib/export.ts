import { jsPDF } from "jspdf";
import JSZip from "jszip";

export async function exportPdf(svgs: string[], title: string, draft: boolean): Promise<Blob> {
  const pdf = new jsPDF({ unit: "pt", format: "a4" });
  for (let i = 0; i < svgs.length; i += 1) {
    if (i > 0) pdf.addPage();
    const image = await svgToPng(svgs[i]);
    pdf.addImage(image, "PNG", 24, 36, 547, 760);
    if (draft) {
      pdf.setTextColor(180, 40, 40);
      pdf.text("DRAFT / RASCUNHO", 24, 24);
    }
    pdf.setTextColor(40, 40, 40);
    pdf.text(title, 24, 820);
  }
  return pdf.output("blob");
}

async function svgToPng(svg: string): Promise<string> {
  const blob = new Blob([svg], { type: "image/svg+xml" });
  const url = URL.createObjectURL(blob);
  const image = new Image();
  image.src = url;
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = image.width || 1200;
  canvas.height = image.height || 1600;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("canvas");
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0);
  URL.revokeObjectURL(url);
  return canvas.toDataURL("image/png");
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

export async function exportMxl(musicXml: string, title: string): Promise<Blob> {
  const zip = new JSZip();
  zip.file(
    "META-INF/container.xml",
    `<?xml version="1.0"?><container><rootfiles><rootfile full-path="${title}.musicxml"/></rootfiles></container>`,
  );
  zip.file(`${title}.musicxml`, musicXml);
  return zip.generateAsync({ type: "blob" });
}
