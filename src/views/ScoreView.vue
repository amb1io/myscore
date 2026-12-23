<template>
  <section v-if="score" class="reader-view">
    <header class="reader-toolbar">
      <router-link to="/library">{{ session.t("back") }}</router-link>
      <router-link to="/import">{{ session.t("import") }}</router-link>
      <h1>{{ score.title }}</h1>
      <span class="muted">{{ score.status === "reviewed" ? session.t("reviewed") : session.t("draft") }}</span>
      <button @click="togglePlay">{{ playing ? session.t("pause") : session.t("play") }}</button>
      <button class="ghost" @click="stopPlay">{{ session.t("stop") }}</button>
      <label>{{ session.t("tempo") }} <input v-model.number="tempo" type="range" min="0.5" max="1.5" step="0.05" /></label>
      <label><input v-model="metronome" type="checkbox" /> {{ session.t("metronome") }}</label>
      <label>{{ session.t("zoom") }} <input v-model.number="zoom" type="range" min="0.6" max="1.8" step="0.1" /></label>
      <button class="ghost" @click="togglePaged">{{ paged ? session.t("continuous") : session.t("paged") }}</button>
      <button v-if="paged" class="ghost" :disabled="pageIndex <= 0" @click="pageIndex -= 1">{{ session.t("prevPage") }}</button>
      <button v-if="paged" class="ghost" :disabled="pageIndex >= pageCount - 1" @click="pageIndex += 1">{{ session.t("nextPage") }}</button>
      <button class="ghost" :class="{ active: editing }" @click="toggleEdit">{{ session.t("editScore") }}</button>
      <button class="ghost" :disabled="!canEditPitch" @click="shiftPitch(1)">{{ session.t("pitchUp") }}</button>
      <button class="ghost" :disabled="!canEditPitch" @click="shiftPitch(-1)">{{ session.t("pitchDown") }}</button>
      <button class="ghost" :disabled="!selectedId" @click="addRest">{{ session.t("addRest") }}</button>
      <button class="ghost" :disabled="!selectedId" @click="addRepeat('forward')">{{ session.t("repeatStart") }}</button>
      <button class="ghost" :disabled="!selectedId" @click="addRepeat('backward')">{{ session.t("repeatEnd") }}</button>
      <span v-if="editing" class="muted">{{ selectedLabel }}</span>
      <button class="ghost" @click="chooseTool('pen')">{{ session.t("pen") }}</button>
      <button class="ghost" @click="chooseTool('highlighter')">{{ session.t("highlighter") }}</button>
      <button class="ghost" @click="chooseTool('text')">{{ session.t("text") }}</button>
      <button class="ghost" @click="undo">{{ session.t("undo") }}</button>
      <button class="ghost" @click="reviewOpen = !reviewOpen">{{ session.t("reviewPanel") }}</button>
      <button @click="markReviewed">{{ session.t("acceptReview") }}</button>
      <button class="ghost" @click="save">{{ session.t("save") }}</button>
      <button class="ghost" @click="doExport('pdf')">{{ session.t("exportPdf") }}</button>
      <button class="ghost" @click="doExport('xml')">{{ session.t("exportXml") }}</button>
      <button class="ghost" @click="doExport('midi')">{{ session.t("exportMidi") }}</button>
    </header>
    <p v-if="progress" class="muted reader-banner">{{ progress }}</p>
    <p v-if="score.status !== 'reviewed'" class="warn reader-banner">{{ session.t("importWarn") }}</p>
    <p v-if="conflict" class="warn reader-banner">{{ session.t("conflict") }}</p>
    <div class="reader-stage" ref="stageEl" :style="{ '--reader-zoom': String(zoom) }">
      <div class="reader-sheet player-sheet" ref="sheetEl"></div>
      <div
        class="reading-indicator"
        role="meter"
        :aria-label="session.t('readingIndicator')"
        :aria-valuenow="Math.round(indicatorProgress * 100)"
        :style="{ top: indicatorTop() }"
      ></div>
      <canvas
        class="annot"
        :class="{ editing }"
        ref="annotEl"
        @pointerdown="startStroke"
        @pointermove="moveStroke"
        @pointerup="endStroke"
      ></canvas>
      <aside v-if="reviewOpen" class="review-drawer stack">
        <h2>{{ session.t("original") }}</h2>
        <div v-for="(page, index) in score.pages" :key="index" class="page-wrap">
          <img :src="page" alt="" style="width: 100%;" />
        </div>
        <h2>{{ session.t("recognized") }}</h2>
        <div
          v-for="(svg, index) in svgs"
          :key="index"
          class="score-svg"
        >
          <div v-html="svg" @click="onScoreClick"></div>
        </div>
        <section class="stack">
          <h2>{{ session.t("correct") }}</h2>
          <div v-for="note in notes" :key="note.id" class="row">
            <span>{{ note.id }}</span>
            <input :value="note.pitch" @change="correct(note.index, { pitch: ($event.target as HTMLInputElement).value, rest: false })" :placeholder="session.t('pitch')" />
            <input :value="note.duration" @change="correct(note.index, { duration: ($event.target as HTMLInputElement).value })" :placeholder="session.t('duration')" />
            <label><input type="checkbox" :checked="note.rest" @change="correct(note.index, { rest: ($event.target as HTMLInputElement).checked })" /> {{ session.t("rest") }}</label>
            <input :value="note.voice" @change="correct(note.index, { voice: ($event.target as HTMLInputElement).value })" :placeholder="session.t('voice')" />
          </div>
        </section>
      </aside>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useRoute } from "vue-router";
import { getLocalScore, putLocalScore, type AnnotationStroke, type LocalScore } from "../lib/db";
import {
  addRepeatAtNote,
  applyNoteCorrection,
  emptyMusicXml,
  ensureScoreIds,
  insertRestAfter,
  parseNotes,
  shiftNotePitch,
  titleFromXml,
} from "../lib/musicxml";
import { renderMidi, renderPages, timemap } from "../lib/verovio";
import { playMidi, type PlaybackHandle } from "../lib/playback";
import { downloadBlob, exportMxl, exportPdf } from "../lib/export";
import { recognizePage } from "../lib/omr";
import { pushScore } from "../lib/sync";
import { VerovioRenderer } from "../vendor/musicxml-player/VerovioRenderer";
import { useSession } from "../stores/session";

const session = useSession();
const route = useRoute();
const score = ref<LocalScore | null>(null);
const svgs = ref<string[]>([]);
const notes = ref<ReturnType<typeof parseNotes>>([]);
const stageEl = ref<HTMLElement | null>(null);
const sheetEl = ref<HTMLElement | null>(null);
const annotEl = ref<HTMLCanvasElement | null>(null);
const playing = ref(false);
const tempo = ref(1);
const metronome = ref(false);
const zoom = ref(1);
const paged = ref(false);
const pageIndex = ref(0);
const tool = ref<AnnotationStroke["tool"]>("pen");
const conflict = ref(false);
const reviewOpen = ref(false);
const indicatorProgress = ref(0.12);
const progress = ref("");
const editing = ref(true);
const selectedId = ref("");
let handle: PlaybackHandle | null = null;
let current: AnnotationStroke | null = null;
let renderer: VerovioRenderer | null = null;
let sheetBound = false;
const history: Array<{ musicXml: string; annotations: AnnotationStroke[] }> = [];
const pageCount = computed(() => Math.max(svgs.value.length, 1));
const selectedNote = computed(() => notes.value.find((note) => note.id === selectedId.value) || null);
const canEditPitch = computed(() => Boolean(selectedNote.value && !selectedNote.value.rest));
const selectedLabel = computed(() => {
  if (!selectedNote.value) return session.t("clickNote");
  const value = selectedNote.value.rest ? session.t("rest") : selectedNote.value.pitch;
  return `${session.t("selectedNote")}: ${value}`;
});

onMounted(async () => {
  const id = String(route.params.id);
  score.value = (await getLocalScore(id)) || null;
  if (!score.value) return;
  await refresh();
  if (!score.value.recognitionEngine) {
    try {
      score.value = await pushScore(score.value);
    } catch {
      conflict.value = true;
    }
    await recognizeImported();
  }
});

onBeforeUnmount(() => {
  stopPlay();
  renderer?.destroy();
  renderer = null;
});

watch([zoom, paged, pageIndex], async () => {
  await nextTick();
  await renderer?.resize();
  renderer?.showPage(paged.value ? pageIndex.value + 1 : null);
  layoutOverlay();
});

async function dataUrlToBlob(dataUrl: string): Promise<Blob> {
  const response = await fetch(dataUrl);
  return response.blob();
}

async function recognizeImported() {
  if (!score.value) return;
  const xmlParts: string[] = [];
  let engine: string | null = null;
  let report = "";
  let usedCloud = false;
  progress.value = session.t("recognizing");
  try {
    for (const [index, pageUrl] of score.value.pages.entries()) {
      progress.value = `${session.t("recognizing")} ${index + 1}/${score.value.pages.length}`;
      const page = await dataUrlToBlob(pageUrl);
      const result = await recognizePage(page, (item) => {
        if (item.stage === "fallback-web") progress.value = session.t("fallbackLocal");
        if (item.stage === "fallback-cloud" || item.stage === "cloud") progress.value = session.t("fallbackCloud");
      });
      engine = result.engine;
      usedCloud = usedCloud || result.usedCloud;
      report = result.report || result.reason || "";
      if (result.musicXml) xmlParts.push(result.musicXml);
    }
    const musicXml = xmlParts[0] || emptyMusicXml(score.value.sourceName);
    score.value = {
      ...score.value,
      title: titleFromXml(musicXml, score.value.sourceName),
      musicXml,
      recognitionEngine: engine || "none",
      report: usedCloud ? session.t("cloudNotice") : report || (xmlParts.length ? "" : session.t("notMusic")),
      updatedAt: new Date().toISOString(),
      dirty: true,
    };
    await putLocalScore(score.value);
    try {
      score.value = await pushScore(score.value);
      const source = score.value.pages[0];
      if (source) {
        const blob = await dataUrlToBlob(source);
        await fetch(`/api/scores/${score.value.id}/source`, { method: "PUT", credentials: "include", body: blob });
      }
    } catch {
      conflict.value = true;
    }
    await refresh();
  } finally {
    progress.value = "";
  }
}

async function refresh() {
  if (!score.value) return;
  score.value.musicXml = ensureScoreIds(score.value.musicXml);
  notes.value = parseNotes(score.value.musicXml);
  await nextTick();
  if (!sheetEl.value || !stageEl.value) return;
  renderer?.destroy();
  renderer = new VerovioRenderer({ scale: Math.round(50 * zoom.value) });
  await renderer.initialize(
    {
      moveTo: (index, start, offset) => renderer?.moveTo(index, start, offset),
    },
    sheetEl.value,
    score.value.musicXml,
    stageEl.value,
  );
  svgs.value = renderer.pages().length ? renderer.pages() : await renderPages(score.value.musicXml);
  renderer.showPage(paged.value ? pageIndex.value + 1 : null);
  if (pageIndex.value >= pageCount.value) pageIndex.value = 0;
  bindSheetClicks();
  paintSelection();
  layoutOverlay();
}

function bindSheetClicks() {
  if (sheetBound || !sheetEl.value) return;
  sheetEl.value.addEventListener("click", onSheetEditClick, true);
  sheetBound = true;
}

function writtenId(id: string) {
  return id.replace(/-rend\d+$/g, "");
}

function paintSelection() {
  sheetEl.value?.querySelectorAll(".selected-note").forEach((node) => node.classList.remove("selected-note"));
  if (!selectedId.value) return;
  const selected = sheetEl.value?.querySelector(`#${CSS.escape(selectedId.value)}`);
  selected?.classList.add("selected-note");
}

function noteFromClick(event: MouseEvent): Element | null {
  const target = event.target as Element | null;
  const direct = target?.closest("g.note, g.rest");
  if (direct?.id) return direct;
  return (
    document
      .elementsFromPoint(event.clientX, event.clientY)
      .map((node) => node.closest("g.note, g.rest"))
      .find((node) => node?.id) || null
  );
}

function onSheetEditClick(event: MouseEvent) {
  if (!editing.value) return;
  const item = noteFromClick(event);
  if (!item?.id) return;
  event.preventDefault();
  event.stopPropagation();
  selectedId.value = writtenId(item.id);
  paintSelection();
}

function toggleEdit() {
  editing.value = !editing.value;
}

function chooseTool(next: AnnotationStroke["tool"]) {
  tool.value = next;
  editing.value = false;
}

function snapshot() {
  if (!score.value) return;
  history.push({
    musicXml: score.value.musicXml,
    annotations: JSON.parse(JSON.stringify(score.value.annotations)) as AnnotationStroke[],
  });
}

async function persistEdit() {
  if (!score.value) return;
  score.value.status = "draft";
  score.value.updatedAt = new Date().toISOString();
  score.value.dirty = true;
  stopPlay();
  await putLocalScore(score.value);
  await refresh();
}

async function applyEdit(nextXml: string) {
  if (!score.value || nextXml === score.value.musicXml) return;
  snapshot();
  score.value.musicXml = nextXml;
  await persistEdit();
}

function togglePaged() {
  paged.value = !paged.value;
}

function indicatorTop() {
  const stage = stageEl.value;
  const cursor = stage?.querySelector<HTMLElement>("[data-player-cursor='true']");
  if (playing.value && stage && cursor) {
    const stageRect = stage.getBoundingClientRect();
    const cursorRect = cursor.getBoundingClientRect();
    return `${Math.max(0, cursorRect.top - stageRect.top)}px`;
  }
  return `${Math.min(100, Math.max(0, indicatorProgress.value * 100))}%`;
}

function layoutOverlay() {
  const canvas = annotEl.value;
  const stage = stageEl.value;
  const sheet = sheetEl.value;
  if (!canvas || !stage || !sheet) return;
  canvas.width = Math.max(stage.clientWidth, sheet.scrollWidth, 800);
  canvas.height = Math.max(stage.clientHeight, sheet.scrollHeight, 1000);
  canvas.style.width = `${canvas.width}px`;
  canvas.style.height = `${canvas.height}px`;
  redraw();
}

function pageAt(y: number) {
  const sheets = sheetEl.value?.querySelectorAll("svg") || [];
  for (const [index, svg] of sheets.entries()) {
    const top = (svg as SVGElement).offsetTop;
    const height = (svg as SVGElement).clientHeight;
    if (y >= top && y <= top + height) return index;
  }
  return paged.value ? pageIndex.value : 0;
}

function redraw() {
  const canvas = annotEl.value;
  const context = canvas?.getContext("2d");
  if (!canvas || !context || !score.value) return;
  context.clearRect(0, 0, canvas.width, canvas.height);
  const sheets = [...(sheetEl.value?.querySelectorAll("svg") || [])] as SVGElement[];
  for (const stroke of score.value.annotations) {
    const page = sheets[stroke.page];
    const offsetY = page?.offsetTop || 0;
    context.strokeStyle = stroke.color;
    context.lineWidth = stroke.width;
    context.globalAlpha = stroke.tool === "highlighter" ? 0.35 : 1;
    context.beginPath();
    stroke.points.forEach((point, i) => (i ? context.lineTo(point.x, point.y + offsetY) : context.moveTo(point.x, point.y + offsetY)));
    context.stroke();
    if (stroke.tool === "text" && stroke.text) context.fillText(stroke.text, stroke.points[0]?.x || 0, (stroke.points[0]?.y || 0) + offsetY);
    context.globalAlpha = 1;
  }
}

function startStroke(event: PointerEvent) {
  const canvas = annotEl.value;
  if (!canvas) return;
  const rect = canvas.getBoundingClientRect();
  const y = event.clientY - rect.top;
  current = {
    id: crypto.randomUUID(),
    page: pageAt(y),
    tool: tool.value,
    color: tool.value === "highlighter" ? "#e8c872" : "#8a3b12",
    width: tool.value === "highlighter" ? 12 : 2,
    points: [{ x: event.clientX - rect.left, y }],
    text: tool.value === "text" ? prompt(session.t("text")) || "" : undefined,
  };
}

function moveStroke(event: PointerEvent) {
  if (!current) return;
  const canvas = annotEl.value;
  if (!canvas) return;
  const rect = canvas.getBoundingClientRect();
  current.points.push({ x: event.clientX - rect.left, y: event.clientY - rect.top });
}

function endStroke() {
  if (!current || !score.value) return;
  const page = current.page;
  const offsetY = ((sheetEl.value?.querySelectorAll("svg")[page] as SVGElement | undefined)?.offsetTop) || 0;
  current.points = current.points.map((point) => ({ x: point.x, y: point.y - offsetY }));
  snapshot();
  score.value.annotations.push(current);
  redraw();
  current = null;
}

async function undo() {
  if (!score.value) return;
  const previous = history.pop();
  if (previous) {
    score.value.musicXml = previous.musicXml;
    score.value.annotations = previous.annotations;
    await persistEdit();
    return;
  }
  score.value.annotations.pop();
  redraw();
}

async function correct(index: number, patch: { pitch?: string; duration?: string; rest?: boolean; voice?: string }) {
  if (!score.value) return;
  await applyEdit(applyNoteCorrection(score.value.musicXml, index, patch));
}

async function shiftPitch(direction: 1 | -1) {
  if (!score.value || !selectedId.value) return;
  await applyEdit(shiftNotePitch(score.value.musicXml, selectedId.value, direction));
}

async function addRest() {
  if (!score.value || !selectedId.value) return;
  await applyEdit(insertRestAfter(score.value.musicXml, selectedId.value));
}

async function addRepeat(direction: "forward" | "backward") {
  if (!score.value || !selectedId.value) return;
  await applyEdit(addRepeatAtNote(score.value.musicXml, selectedId.value, direction));
}

async function markReviewed() {
  if (!score.value) return;
  score.value.status = "reviewed";
  await save();
}

async function save() {
  if (!score.value) return;
  score.value.updatedAt = new Date().toISOString();
  score.value.dirty = true;
  await putLocalScore(score.value);
  try {
    score.value = await pushScore(score.value);
    conflict.value = false;
  } catch {
    conflict.value = true;
  }
}

async function togglePlay() {
  if (!score.value) return;
  if (playing.value) {
    handle?.stop();
    playing.value = false;
    return;
  }
  const midi = await renderMidi(score.value.musicXml);
  const map = await timemap(score.value.musicXml);
  const duration = Math.max(...map.map((event) => event.tstamp), 1);
  handle = await playMidi(midi, {
    tempoScale: tempo.value,
    metronome: metronome.value,
    onTick: (ms) => {
      indicatorProgress.value = Math.min(1, Math.max(0, ms / duration));
      renderer?.follow(ms);
    },
  });
  playing.value = true;
}

function stopPlay() {
  handle?.stop();
  playing.value = false;
  indicatorProgress.value = 0.12;
}

function onScoreClick(event: MouseEvent) {
  const target = event.target as HTMLElement;
  const note = target.closest("[id]");
  if (note) note.classList.add("highlight");
}

async function doExport(kind: "pdf" | "xml" | "midi") {
  if (!score.value) return;
  if (kind === "xml") {
    downloadBlob(new Blob([score.value.musicXml], { type: "application/xml" }), `${score.value.title}.musicxml`);
    downloadBlob(await exportMxl(score.value.musicXml, score.value.title), `${score.value.title}.mxl`);
  } else if (kind === "midi") {
    downloadBlob(new Blob([await renderMidi(score.value.musicXml)]), `${score.value.title}.mid`);
  } else {
    downloadBlob(await exportPdf(svgs.value, score.value.title, score.value.status !== "reviewed"), `${score.value.title}.pdf`);
  }
}
</script>

<style scoped>
.reader-banner { margin: 0; padding: 0.35rem 0.8rem; background: #1b1a17; }
.annot { position: absolute; top: 0; left: 0; z-index: 3; }
.annot.editing { pointer-events: none; }
.reader-toolbar button:disabled { opacity: 0.45; cursor: default; }
.reader-toolbar button.active { outline: 2px solid #e8c872; }
</style>
