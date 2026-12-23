/**
 * Adapted from musicxml-player src/VerovioRenderer.ts
 * https://github.com/infojunkie/musicxml-player
 * Copyright Karim Ratib
 * License: GPL-3.0-only
 *
 * Combined with MyScore under AGPL-3.0. The musicxml-player portion remains
 * available under GPL-3.0-only. See LICENSE and NOTICE in this directory.
 */
import { elementsAtTime, renderScore } from "../../lib/verovio-worker";

export interface TimemapEntryFixed {
  tstamp: number;
  qstamp: number;
  on?: string[];
  off?: string[];
  restsOn?: string[];
  restsOff?: string[];
  tempo?: number;
  measureOn: string;
}

export interface CursorOptions {
  scrollOffset: number;
}

interface ElementsAtTimeFixed {
  notes: string[];
  rests: string[];
  chords: string[];
  page: number;
  measure: string;
}

interface MeasureTimemapEntry {
  measure: number;
  timestamp: number;
  duration: number;
}

export interface ScorePlayer {
  moveTo(index: number, start: number, offset: number): void;
}

function writtenId(id: string | undefined): string {
  return (id || "").replace(/-rend\d+$/g, "");
}

export class VerovioRenderer {
  private _ready: boolean;
  private _musicXml: string;
  private _version: string;
  private _player: ScorePlayer | null;
  private _notes: Array<string>;
  private _container: HTMLElement | null;
  private _cursorHost: HTMLElement | null;
  private _vrvOptions: {
    breaks: string;
    adjustPageHeight: boolean;
    scale: number;
    footer: string;
    header: string;
  };
  private _cursorOptions: CursorOptions;
  private _timemap: MeasureTimemapEntry[];
  private _measures: {
    rects: DOMRect[];
    elements: SVGGElement[];
  };
  private _cursor: HTMLDivElement;
  private _position: {
    x: number;
    y: number;
    height: number;
  };
  private _scroll: {
    offset: number;
    left: number;
    top: number;
  };
  private _measure: {
    index: number;
    start: number;
    offset: number;
    duration: number | undefined;
  };
  private _pages: string[];

  constructor(vrvOptions?: Partial<VerovioRenderer["_vrvOptions"]>, cursorOptions?: CursorOptions) {
    this._ready = false;
    this._musicXml = "";
    this._version = "";
    this._player = null;
    this._notes = [];
    this._container = null;
    this._cursorHost = null;
    this._vrvOptions = {
      breaks: "encoded",
      adjustPageHeight: true,
      scale: 50,
      footer: "none",
      header: "none",
      ...vrvOptions,
    };
    this._cursorOptions = {
      scrollOffset: 50,
      ...cursorOptions,
    };
    this._timemap = [];
    this._measures = {
      rects: [],
      elements: [],
    };
    this._scroll = {
      offset: 0,
      left: 0,
      top: 0,
    };
    this._position = {
      x: 0,
      y: 0,
      height: 0,
    };
    this._measure = {
      index: 0,
      start: 0,
      offset: 0,
      duration: 0,
    };
    this._pages = [];
    this._cursor = document.createElement("div");
    this._cursor.className = "player-cursor";
    this._cursor.setAttribute("data-player-cursor", "true");
  }

  destroy() {
    this._cursor?.remove();
    this._ready = false;
    this._container = null;
  }

  async initialize(player: ScorePlayer, container: HTMLElement, musicXml: string, cursorHost?: HTMLElement): Promise<void> {
    this._player = player;
    this._container = container;
    this._cursorHost = cursorHost || container.parentElement;

    this._musicXml = musicXml;
    this._cursor.remove();
    this._cursorHost?.appendChild(this._cursor);
    this._container.addEventListener("scroll", () => {
      this._moveCursor();
    });

    await this._drawSheet();
    await this.moveTo(0, 0, 0);
  }

  follow(timestamp: number) {
    if (!this._timemap.length) return;
    let index = 0;
    for (let i = 0; i < this._timemap.length; i += 1) {
      if (this._timemap[i].timestamp <= timestamp) index = i;
      else break;
    }
    const entry = this._timemap[index];
    const next = this._timemap[index + 1];
    const duration = next ? Math.max(1, next.timestamp - entry.timestamp) : undefined;
    void this.moveTo(index, entry.timestamp, Math.max(0, timestamp - entry.timestamp), duration);
  }

  pages(): string[] {
    return this._pages;
  }

  pageCount(): number {
    return this._pages.length;
  }

  currentPage(): number {
    const svg = this._container?.querySelector("svg");
    const page = svg?.getAttribute("data-page");
    return page ? Number(page) : 1;
  }

  showPage(page: number | null) {
    const sheets = this._container?.querySelectorAll("svg") || [];
    sheets.forEach((svg, index) => {
      svg.style.display = page && index + 1 !== page ? "none" : "block";
    });
    this._moveCursor();
  }

  async moveTo(index: number, start: number, offset: number, duration?: number) {
    if (!this._ready || !this._timemap[index]) return;
    this._measure = {
      index,
      start,
      offset,
      duration,
    };

    const timestamp = this._timemap[index].timestamp + offset;
    const elements = (await elementsAtTime(timestamp)).elements as ElementsAtTimeFixed;
    const notes = [...(elements.notes || []), ...(elements.rests || [])].map(writtenId);
    const measureId = writtenId(elements.measure);
    const measureIndex = this._measures.elements.findIndex((measure) => measure.id === measureId);
    if (measureIndex >= 0) this._measure.index = measureIndex;
    if (!notes.length) {
      const mRest = this._measureElement()?.querySelector("g.mRest");
      if (mRest?.id) notes.push(mRest.id);
    }

    if (notes.length !== this._notes.length || !this._notes.every((noteid, noteIndex) => notes[noteIndex] === noteid)) {
      this._notes.forEach((noteid) => {
        if (!notes.includes(noteid)) {
          const note = document.getElementById(noteid);
          note?.setAttribute("fill", "#000");
          note?.setAttribute("stroke", "#000");
        }
      });
      this._notes = notes;
      this._notes.forEach((noteid) => {
        const note = document.getElementById(noteid);
        if (!note) return;
        note.setAttribute("fill", "rgb(234, 107, 36)");
        note.setAttribute("stroke", "rgb(234, 107, 36)");

        if (this._isHorizontalLayout()) {
          if (!duration) {
            note.scrollIntoView({
              behavior: "smooth",
              inline: "center",
              block: "nearest",
            });
          }
        } else {
          const system = note.closest("g.system");
          system?.scrollIntoView({ behavior: "smooth", block: "center" });
        }
      });
    }

    const measureRect = this._measureRect();
    if (this._isHorizontalLayout() && duration && measureRect) {
      const scrollOffset = Math.round(
        measureRect.left -
          this._cursorOptions.scrollOffset +
          Math.min(1.0, offset / duration) * measureRect.width,
      );
      if (scrollOffset !== this._scroll.offset) {
        this._container?.scrollTo({ behavior: "auto", left: scrollOffset });
        this._scroll.offset = scrollOffset;
      }
    }

    this._moveCursor();
  }

  async resize(): Promise<void> {
    if (this._container && this._ready) {
      await this._drawSheet();
      this._notes = [];
      await this.moveTo(this._measure.index, this._measure.start, this._measure.offset, this._measure.duration);
    }
  }

  get version(): string {
    if (!this._ready) throw new Error("Verovio renderer is not initialized.");
    return `verovio v${this._version}`;
  }

  private _isHorizontalLayout(): boolean {
    return this._vrvOptions.breaks === "none";
  }

  private _measureElement(): SVGGElement | undefined {
    return this._measures.elements[this._measure.index];
  }

  private _measureRect(): DOMRect | undefined {
    return this._measures.rects[this._measure.index];
  }

  private _moveCursor() {
    if (!this._notes.length || !this._container) return;

    let x = 0;
    const measureRect = this._measureRect();
    if (this._measure.duration && measureRect) {
      x = Math.round(
        window.scrollX +
          measureRect.left -
          this._container.scrollLeft +
          Math.min(1.0, this._measure.offset / this._measure.duration) * measureRect.width,
      );
    } else {
      const note = document.getElementById(this._notes[0]);
      x = note?.getBoundingClientRect().left || 0;
    }
    const system = this._measureElement()?.closest("g.system");
    const systemRect = system?.getBoundingClientRect();
    if (!systemRect) return;
    const host = this._cursorHost || this._container;
    const hostRect = host.getBoundingClientRect();
    this._position = {
      x: x - hostRect.left + host.scrollLeft,
      y: systemRect.top - hostRect.top + host.scrollTop,
      height: systemRect.height,
    };
    this._cursor.style.transform = `translate(${this._position.x}px,${this._position.y}px)`;
    this._cursor.style.height = `${this._position.height}px`;
  }

  private async _drawSheet() {
    if (!this._container) throw new Error("Verovio renderer is not initialized.");

    const host = this._cursorHost || this._container.parentElement || this._container;
    const rendered = await renderScore(
      this._musicXml,
      (this._container.clientWidth * 100) / (this._vrvOptions.scale ?? 100),
      (host.clientHeight * 100) / (this._vrvOptions.scale ?? 100),
      this._vrvOptions.scale,
    );
    this._ready = true;
    this._version = rendered.version;
    const pages = rendered.pages;
    this._pages = pages;
    this._container.innerHTML = pages.join("");
    this._container.querySelectorAll("svg").forEach((svg, index) => {
      svg.setAttribute("data-page", String(index + 1));
      svg.setAttribute("data-rendered-score", "true");
      svg.style.display = "block";
      svg.style.width = "100%";
      svg.style.height = "auto";
      svg.style.background = "#fff";
    });

    let firstNoteid: string | null = null;
    this._timemap = [];
    rendered.timemap.forEach((raw) => {
      const event = raw as TimemapEntryFixed;
      if ("measureOn" in event) {
        this._timemap.push({
          measure: this._timemap.length,
          timestamp: event.tstamp,
          duration: 0,
        });
      }

      const localIndex = this._timemap.length - 1;
      if (localIndex < 0) return;
      const localStart = this._timemap[localIndex].timestamp;
      const localOffset = event.tstamp - localStart + 1;
      [...(event.on || []), ...(event.restsOn || [])].map(writtenId).forEach((noteid) => {
        if (!firstNoteid) firstNoteid = noteid;
        document.getElementById(noteid)?.addEventListener("click", () => {
          this._player?.moveTo(localIndex, localStart, localOffset);
        });
      });
    });

    this._measures.elements = [];
    this._measures.rects = [];
    const measures = this._container.querySelectorAll<SVGGElement>("svg g.measure");
    measures.forEach((measure, i) => {
      this._measures.elements.push(measure);
      const staff = measure.querySelector("g.staff");
      const rect = staff?.getBoundingClientRect();
      if (!rect) return;
      const note = firstNoteid ? measure.querySelector(`#${CSS.escape(firstNoteid)}`) : null;
      const fallback = note ?? measure.querySelector("g.mRest");
      if (i > 0 || !fallback) {
        this._measures.rects.push(
          DOMRect.fromRect({
            x: rect.x + window.scrollX + this._container!.scrollLeft,
            y: rect.y + window.scrollY + this._container!.scrollTop,
            height: rect.height,
            width: rect.width,
          }),
        );
      } else {
        const noteRect = fallback.getBoundingClientRect();
        this._measures.rects.push(
          DOMRect.fromRect({
            x: noteRect.x + window.scrollX + this._container!.scrollLeft,
            y: rect.y + window.scrollY + this._container!.scrollTop,
            height: rect.height,
            width: rect.width - (noteRect.x - rect.x),
          }),
        );
      }
    });
  }
}
