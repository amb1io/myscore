import createVerovioModule from "verovio/wasm";
import { VerovioToolkit } from "verovio/esm";

interface RenderRequest {
  id: number;
  type: "render";
  musicXml: string;
  pageWidth: number;
  pageHeight: number;
  scale: number;
}

interface TimeRequest {
  id: number;
  type: "elementsAtTime";
  timestamp: number;
}

interface MidiRequest {
  id: number;
  type: "midi";
  musicXml: string;
}

interface TimemapRequest {
  id: number;
  type: "timemap";
  musicXml: string;
}

type WorkerRequest = RenderRequest | TimeRequest | MidiRequest | TimemapRequest;

let toolkitPromise: Promise<VerovioToolkit> | null = null;

async function getToolkit(): Promise<VerovioToolkit> {
  if (!toolkitPromise) {
    toolkitPromise = createVerovioModule().then((module) => new VerovioToolkit(module));
  }
  return toolkitPromise;
}

function playbackOptions(extra: Record<string, unknown> = {}) {
  return {
    expandNever: false,
    xmlIdChecksum: true,
    ...extra,
  };
}

function notatedId(toolkit: VerovioToolkit, id: string | undefined): string {
  if (!id) return "";
  return toolkit.getNotatedIdForElement(id) || id.replace(/-rend\d+$/g, "");
}

function notatedElements(
  toolkit: VerovioToolkit,
  elements: { notes?: string[]; rests?: string[]; chords?: string[]; page?: number; measure?: string },
) {
  return {
    ...elements,
    notes: (elements.notes || []).map((id) => notatedId(toolkit, id)),
    rests: (elements.rests || []).map((id) => notatedId(toolkit, id)),
    chords: (elements.chords || []).map((id) => notatedId(toolkit, id)),
    measure: notatedId(toolkit, elements.measure),
  };
}

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const message = event.data;
  try {
    const toolkit = await getToolkit();
    if (message.type === "render") {
      toolkit.setOptions(
        playbackOptions({
          breaks: "encoded",
          adjustPageHeight: true,
          scale: message.scale,
          footer: "none",
          header: "none",
          pageWidth: message.pageWidth,
          pageHeight: message.pageHeight,
        }),
      );
      if (!toolkit.loadData(message.musicXml)) throw new Error("Verovio could not load this MusicXML.");
      toolkit.redoLayout({ resetCache: false });
      const pages: string[] = [];
      for (let page = 1; page <= toolkit.getPageCount(); page += 1) pages.push(toolkit.renderToSVG(page));
      const timemap = toolkit.renderToTimemap({ includeMeasures: true, includeRests: true });
      self.postMessage({
        id: message.id,
        type: "render-result",
        pages,
        timemap,
        version: toolkit.getVersion(),
      });
      return;
    }
    if (message.type === "elementsAtTime") {
      const elements = toolkit.getElementsAtTime(message.timestamp) as {
        notes?: string[];
        rests?: string[];
        chords?: string[];
        page?: number;
        measure?: string;
      };
      self.postMessage({
        id: message.id,
        type: "elements-result",
        elements: notatedElements(toolkit, elements),
      });
      return;
    }
    if (message.type === "midi") {
      toolkit.setOptions(playbackOptions());
      if (!toolkit.loadData(message.musicXml)) throw new Error("Verovio could not load this MusicXML.");
      self.postMessage({ id: message.id, type: "midi-result", midi: toolkit.renderToMIDI() });
      return;
    }
    toolkit.setOptions(playbackOptions());
    if (!toolkit.loadData(message.musicXml)) throw new Error("Verovio could not load this MusicXML.");
    self.postMessage({
      id: message.id,
      type: "timemap-result",
      timemap: toolkit.renderToTimemap({ includeMeasures: true, includeRests: true }),
    });
  } catch (error) {
    self.postMessage({
      id: message.id,
      type: "error",
      message: error instanceof Error ? error.message : "verovio worker failed",
    });
  }
};
