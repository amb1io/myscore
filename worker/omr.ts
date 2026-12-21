const PROMPT = `You are reading a page of printed sheet music.
If the image is not sheet music, reply with JSON only: {"ok":false,"reason":"not_music"}.
If it is sheet music, reply with JSON only, no markdown:
{"ok":true,"title":"","measures":[{"notes":[{"pitch":"C4","duration":"quarter","rest":false}]}]}
Use scientific pitch like C4, F#4, Bb3. duration is one of: whole, half, quarter, eighth, 16th.
If you cannot read the notes reliably, reply {"ok":false,"reason":"unreadable"}.
Do not invent notes.`;

type VisionNote = { pitch?: string; duration?: string; rest?: boolean };
type VisionMeasure = { notes?: VisionNote[] };
type VisionScore = { ok?: boolean; reason?: string; title?: string; measures?: VisionMeasure[] };

function jsonFromText(text: string): VisionScore | null {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(text.slice(start, end + 1)) as VisionScore;
  } catch {
    return null;
  }
}

function escapeXml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function noteXml(note: VisionNote): string {
  const duration = note.duration || "quarter";
  const divisions = 4;
  const durMap: Record<string, number> = { whole: 16, half: 8, quarter: 4, eighth: 2, "16th": 1 };
  const dur = durMap[duration] ?? 4;
  if (note.rest || !note.pitch) {
    return `<note><rest/><duration>${dur}</duration><type>${duration}</type></note>`;
  }
  const match = /^([A-Ga-g])([#b]?)(-?\d)$/.exec(note.pitch.trim());
  if (!match) {
    return `<note><rest/><duration>${dur}</duration><type>${duration}</type></note>`;
  }
  const step = match[1].toUpperCase();
  const alter = match[2] === "#" ? 1 : match[2] === "b" ? -1 : 0;
  const octave = match[3];
  const alterXml = alter ? `<alter>${alter}</alter>` : "";
  return `<note><pitch><step>${step}</step>${alterXml}<octave>${octave}</octave></pitch><duration>${dur}</duration><type>${duration}</type></note>`;
}

export function musicXmlFromVision(score: VisionScore): string | null {
  if (!score.ok || !score.measures?.length) return null;
  const measures = score.measures
    .map((measure, index) => {
      const notes = (measure.notes || []).map(noteXml).join("");
      if (!notes) return "";
      const attrs =
        index === 0
          ? `<attributes><divisions>4</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>`
          : "";
      return `<measure number="${index + 1}">${attrs}${notes}</measure>`;
    })
    .join("");
  if (!measures.includes("<note>")) return null;
  const title = escapeXml(score.title || "Cloud draft");
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">
<score-partwise version="4.0">
  <work><work-title>${title}</work-title></work>
  <part-list><score-part id="P1"><part-name>Music</part-name></score-part></part-list>
  <part id="P1">${measures}</part>
</score-partwise>`;
}

export async function recognizeWithWorkersAi(env: { AI: Ai }, imageBase64: string, mime: string) {
  const dataUri = imageBase64.startsWith("data:") ? imageBase64 : `data:${mime};base64,${imageBase64}`;
  const raw = await env.AI.run("@cf/moondream/moondream3.1-9B-A2B", {
    task: "query",
    image: dataUri,
    question: PROMPT,
    reasoning: false,
    max_tokens: 2048,
    temperature: 0.1,
  });
  const answer =
    typeof raw === "object" && raw && "answer" in raw
      ? String((raw as { answer?: string }).answer || "")
      : JSON.stringify(raw);
  const parsed = jsonFromText(answer);
  if (!parsed) {
    return {
      ok: false as const,
      engine: "cloudflare-moondream",
      reason: "unreadable",
      musicXml: null,
      report: answer.slice(0, 4000),
    };
  }
  const musicXml = musicXmlFromVision(parsed);
  if (!musicXml) {
    return {
      ok: false as const,
      engine: "cloudflare-moondream",
      reason: parsed.reason || "unreadable",
      musicXml: null,
      report: answer.slice(0, 4000),
    };
  }
  return {
    ok: true as const,
    engine: "cloudflare-moondream",
    reason: null,
    musicXml,
    report: answer.slice(0, 4000),
  };
}
