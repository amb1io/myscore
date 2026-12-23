import { renderMidiInWorker, renderScore, timemapInWorker } from "./verovio-worker";

export async function renderPages(musicXml: string): Promise<string[]> {
  const rendered = await renderScore(musicXml, 2100, 2970, 40);
  return rendered.pages;
}

export async function renderMidi(musicXml: string): Promise<Uint8Array> {
  return renderMidiInWorker(musicXml);
}

export async function timemap(musicXml: string): Promise<Array<{ tstamp: number; on?: string[]; off?: string[] }>> {
  return timemapInWorker(musicXml);
}
