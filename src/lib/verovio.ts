import createVerovioModule from "verovio/wasm";
import { VerovioToolkit } from "verovio/esm";

let toolkitPromise: Promise<VerovioToolkit> | null = null;

export async function getToolkit(): Promise<VerovioToolkit> {
  if (!toolkitPromise) {
    toolkitPromise = createVerovioModule().then((module) => {
      const toolkit = new VerovioToolkit(module);
      toolkit.setOptions({
        pageWidth: 2100,
        pageHeight: 2970,
        scale: 40,
        adjustPageHeight: true,
        footer: "none",
        header: "none",
      });
      return toolkit;
    });
  }
  return toolkitPromise;
}

export async function renderPages(musicXml: string): Promise<string[]> {
  const toolkit = await getToolkit();
  toolkit.loadData(musicXml);
  const count = toolkit.getPageCount();
  const pages: string[] = [];
  for (let i = 1; i <= count; i += 1) pages.push(toolkit.renderToSVG(i));
  return pages;
}

export async function renderMidi(musicXml: string): Promise<Uint8Array> {
  const toolkit = await getToolkit();
  toolkit.loadData(musicXml);
  const base64 = toolkit.renderToMIDI();
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export async function timemap(musicXml: string): Promise<Array<{ tstamp: number; on?: string[]; off?: string[] }>> {
  const toolkit = await getToolkit();
  toolkit.loadData(musicXml);
  return toolkit.renderToTimemap({ includeMeasures: true, includeRests: true }) as Array<{
    tstamp: number;
    on?: string[];
    off?: string[];
  }>;
}
