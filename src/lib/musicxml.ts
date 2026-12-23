export interface ScoreNote {
  id: string;
  index: number;
  pitch: string;
  duration: string;
  rest: boolean;
  voice: string;
  alter: number;
}

export function emptyMusicXml(title = "Untitled"): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <work><work-title>${escapeXml(title)}</work-title></work>
  <part-list><score-part id="P1"><part-name>Music</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
      <note><rest measure="yes"/><duration>4</duration></note>
    </measure>
  </part>
</score-partwise>`;
}

export function escapeXml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export function parseNotes(musicXml: string): ScoreNote[] {
  const doc = new DOMParser().parseFromString(musicXml, "application/xml");
  return [...doc.querySelectorAll("note")].map((note, index) => {
    const id = note.getAttribute("id") || `n${index + 1}`;
    if (!note.getAttribute("id")) note.setAttribute("id", id);
    const rest = Boolean(note.querySelector("rest"));
    const step = note.querySelector("step")?.textContent || "C";
    const octave = note.querySelector("octave")?.textContent || "4";
    const alter = Number(note.querySelector("alter")?.textContent || "0");
    const accidental = alter === 1 ? "#" : alter === -1 ? "b" : "";
    return {
      id,
      index,
      pitch: rest ? "" : `${step}${accidental}${octave}`,
      duration: note.querySelector("type")?.textContent || "quarter",
      rest,
      voice: note.querySelector("voice")?.textContent || "1",
      alter,
    };
  });
}

export function applyNoteCorrection(
  musicXml: string,
  index: number,
  patch: { pitch?: string; duration?: string; rest?: boolean; voice?: string },
): string {
  const doc = new DOMParser().parseFromString(musicXml, "application/xml");
  const notes = [...doc.querySelectorAll("note")];
  const note = notes[index];
  if (!note) return musicXml;
  if (patch.voice) {
    let voice = note.querySelector("voice");
    if (!voice) {
      voice = doc.createElement("voice");
      note.appendChild(voice);
    }
    voice.textContent = patch.voice;
  }
  if (patch.duration) {
    let type = note.querySelector("type");
    if (!type) {
      type = doc.createElement("type");
      note.appendChild(type);
    }
    type.textContent = patch.duration;
  }
  if (patch.rest) {
    note.querySelector("pitch")?.remove();
    if (!note.querySelector("rest")) note.insertBefore(doc.createElement("rest"), note.firstChild);
  } else if (patch.pitch) {
    note.querySelector("rest")?.remove();
    const match = /^([A-Ga-g])([#b]?)(-?\d)$/.exec(patch.pitch.trim());
    if (match) {
      let pitch = note.querySelector("pitch");
      if (!pitch) {
        pitch = doc.createElement("pitch");
        note.insertBefore(pitch, note.firstChild);
      }
      pitch.innerHTML = "";
      const step = doc.createElement("step");
      step.textContent = match[1].toUpperCase();
      pitch.appendChild(step);
      if (match[2]) {
        const alter = doc.createElement("alter");
        alter.textContent = match[2] === "#" ? "1" : "-1";
        pitch.appendChild(alter);
      }
      const octave = doc.createElement("octave");
      octave.textContent = match[3];
      pitch.appendChild(octave);
    }
  }
  return new XMLSerializer().serializeToString(doc);
}

export function titleFromXml(musicXml: string, fallback: string): string {
  const doc = new DOMParser().parseFromString(musicXml, "application/xml");
  return doc.querySelector("work-title")?.textContent?.trim() || fallback;
}

const STEPS = ["C", "D", "E", "F", "G", "A", "B"] as const;

function parseDoc(musicXml: string): Document {
  return new DOMParser().parseFromString(musicXml, "application/xml");
}

function serializeDoc(doc: Document): string {
  return new XMLSerializer().serializeToString(doc);
}

function findNote(doc: Document, noteId: string): Element | undefined {
  return [...doc.querySelectorAll("note")].find((note) => note.getAttribute("id") === noteId);
}

function nextId(doc: Document, prefix: string, selector: string): string {
  const used = new Set(
    [...doc.querySelectorAll(selector)].map((node) => node.getAttribute("id")).filter((id): id is string => Boolean(id)),
  );
  let index = 1;
  while (used.has(`${prefix}${index}`)) index += 1;
  return `${prefix}${index}`;
}

function copyChild(doc: Document, source: Element, tag: string, target: Element) {
  const value = source.querySelector(tag)?.textContent;
  if (!value) return;
  const child = doc.createElement(tag);
  child.textContent = value;
  target.appendChild(child);
}

export function ensureScoreIds(musicXml: string): string {
  const doc = parseDoc(musicXml);
  let changed = false;
  const usedNotes = new Set<string>();
  for (const note of doc.querySelectorAll("note")) {
    const id = note.getAttribute("id");
    if (id) {
      usedNotes.add(id);
      continue;
    }
    let index = 1;
    while (usedNotes.has(`n${index}`)) index += 1;
    const next = `n${index}`;
    note.setAttribute("id", next);
    usedNotes.add(next);
    changed = true;
  }
  const usedMeasures = new Set<string>();
  for (const measure of doc.querySelectorAll("measure")) {
    const id = measure.getAttribute("id");
    if (id) {
      usedMeasures.add(id);
      continue;
    }
    let index = 1;
    while (usedMeasures.has(`m${index}`)) index += 1;
    const next = `m${index}`;
    measure.setAttribute("id", next);
    usedMeasures.add(next);
    changed = true;
  }
  return changed ? serializeDoc(doc) : musicXml;
}

export function shiftNotePitch(musicXml: string, noteId: string, direction: 1 | -1): string {
  const doc = parseDoc(musicXml);
  const note = findNote(doc, noteId);
  const pitch = note?.querySelector("pitch");
  const stepEl = pitch?.querySelector("step");
  const octaveEl = pitch?.querySelector("octave");
  if (!note || !pitch || !stepEl || !octaveEl) return musicXml;
  const step = (stepEl.textContent || "C").toUpperCase();
  const current = STEPS.indexOf(step as (typeof STEPS)[number]);
  if (current < 0) return musicXml;
  let next = current + direction;
  let octave = Number(octaveEl.textContent || "4");
  if (next > 6) {
    next = 0;
    octave += 1;
  } else if (next < 0) {
    next = 6;
    octave -= 1;
  }
  stepEl.textContent = STEPS[next];
  octaveEl.textContent = String(octave);
  note.querySelector("accidental")?.remove();
  return serializeDoc(doc);
}

export function insertRestAfter(musicXml: string, noteId: string): string {
  const doc = parseDoc(musicXml);
  const note = findNote(doc, noteId);
  if (!note?.parentNode) return musicXml;
  let insertAfter: Element = note;
  let sibling = note.nextElementSibling;
  while (sibling?.tagName.toLowerCase() === "note" && sibling.querySelector("chord")) {
    insertAfter = sibling;
    sibling = sibling.nextElementSibling;
  }
  const rest = doc.createElement("note");
  rest.setAttribute("id", nextId(doc, "n", "note"));
  rest.appendChild(doc.createElement("rest"));
  copyChild(doc, note, "duration", rest);
  if (!rest.querySelector("duration")) {
    const duration = doc.createElement("duration");
    duration.textContent = "1";
    rest.appendChild(duration);
  }
  copyChild(doc, note, "voice", rest);
  copyChild(doc, note, "type", rest);
  copyChild(doc, note, "staff", rest);
  insertAfter.parentNode?.insertBefore(rest, insertAfter.nextSibling);
  return serializeDoc(doc);
}

function upsertRepeat(doc: Document, measure: Element, direction: "forward" | "backward") {
  const location = direction === "forward" ? "left" : "right";
  let barline = [...measure.querySelectorAll(":scope > barline")].find(
    (item) => (item.getAttribute("location") || "right") === location,
  );
  if (!barline) {
    barline = doc.createElement("barline");
    barline.setAttribute("location", location);
    if (direction === "forward") measure.insertBefore(barline, measure.firstChild);
    else measure.appendChild(barline);
  }
  let style = barline.querySelector("bar-style");
  if (!style) {
    style = doc.createElement("bar-style");
    barline.insertBefore(style, barline.firstChild);
  }
  style.textContent = direction === "forward" ? "heavy-light" : "light-heavy";
  let repeat = barline.querySelector("repeat");
  if (!repeat) {
    repeat = doc.createElement("repeat");
    barline.appendChild(repeat);
  }
  repeat.setAttribute("direction", direction);
}

export function addRepeatAtNote(musicXml: string, noteId: string, direction: "forward" | "backward"): string {
  const doc = parseDoc(musicXml);
  const note = findNote(doc, noteId);
  const measure = note?.closest("measure");
  if (!note || !measure) return musicXml;
  const number = measure.getAttribute("number");
  const measures = number
    ? [...doc.querySelectorAll("measure")].filter((item) => item.getAttribute("number") === number)
    : [measure];
  for (const item of measures) upsertRepeat(doc, item, direction);
  return serializeDoc(doc);
}
