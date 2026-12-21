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
