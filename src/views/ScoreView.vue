<template>
  <section v-if="score" class="stack">
    <div class="row">
      <router-link to="/library">{{ session.t("back") }}</router-link>
      <h1>{{ score.title }}</h1>
      <span class="muted">{{ score.status === "reviewed" ? session.t("reviewed") : session.t("draft") }}</span>
    </div>
    <p v-if="score.status !== 'reviewed'" class="warn">{{ session.t("importWarn") }}</p>
    <div class="row">
      <button @click="togglePlay">{{ playing ? session.t("pause") : session.t("play") }}</button>
      <button class="ghost" @click="stopPlay">{{ session.t("stop") }}</button>
      <label>{{ session.t("tempo") }} <input v-model.number="tempo" type="range" min="0.5" max="1.5" step="0.05" /></label>
      <label><input v-model="metronome" type="checkbox" /> {{ session.t("metronome") }}</label>
      <label>{{ session.t("zoom") }} <input v-model.number="zoom" type="range" min="0.6" max="1.8" step="0.1" /></label>
      <button class="ghost" @click="paged = !paged">{{ paged ? session.t("continuous") : session.t("paged") }}</button>
    </div>
    <div class="row">
      <button class="ghost" @click="tool = 'pen'">{{ session.t("pen") }}</button>
      <button class="ghost" @click="tool = 'highlighter'">{{ session.t("highlighter") }}</button>
      <button class="ghost" @click="tool = 'text'">{{ session.t("text") }}</button>
      <button class="ghost" @click="undo">{{ session.t("undo") }}</button>
      <button @click="markReviewed">{{ session.t("acceptReview") }}</button>
      <button class="ghost" @click="save">{{ session.t("save") }}</button>
    </div>
    <div class="row">
      <button class="ghost" @click="doExport('pdf')">{{ session.t("exportPdf") }}</button>
      <button class="ghost" @click="doExport('xml')">{{ session.t("exportXml") }}</button>
      <button class="ghost" @click="doExport('midi')">{{ session.t("exportMidi") }}</button>
    </div>
    <p v-if="conflict" class="warn">{{ session.t("conflict") }}</p>
    <div class="split">
      <div>
        <h2>{{ session.t("original") }}</h2>
        <div v-for="(page, index) in visiblePages" :key="index" class="page-wrap">
          <img :src="page" alt="" style="width: 100%;" />
        </div>
      </div>
      <div>
        <h2>{{ session.t("recognized") }}</h2>
        <div
          v-for="(svg, index) in visibleSvgs"
          :key="index"
          class="score-svg"
          :style="{ transform: `scale(${zoom})`, transformOrigin: 'top left' }"
        >
          <div v-html="svg" @click="onScoreClick"></div>
          <canvas
            class="annot"
            :ref="(el) => setCanvas(el, index)"
            @pointerdown="startStroke($event, index)"
            @pointermove="moveStroke($event, index)"
            @pointerup="endStroke"
          ></canvas>
        </div>
      </div>
    </div>
    <section class="card stack">
      <h2>{{ session.t("correct") }}</h2>
      <div v-for="note in notes" :key="note.id" class="row">
        <span>{{ note.id }}</span>
        <input :value="note.pitch" @change="correct(note.index, { pitch: ($event.target as HTMLInputElement).value, rest: false })" :placeholder="session.t('pitch')" />
        <input :value="note.duration" @change="correct(note.index, { duration: ($event.target as HTMLInputElement).value })" :placeholder="session.t('duration')" />
        <label><input type="checkbox" :checked="note.rest" @change="correct(note.index, { rest: ($event.target as HTMLInputElement).checked })" /> {{ session.t("rest") }}</label>
        <input :value="note.voice" @change="correct(note.index, { voice: ($event.target as HTMLInputElement).value })" :placeholder="session.t('voice')" />
      </div>
    </section>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { useRoute } from "vue-router";
import { getLocalScore, putLocalScore, type AnnotationStroke, type LocalScore } from "../lib/db";
import { applyNoteCorrection, parseNotes } from "../lib/musicxml";
import { renderMidi, renderPages, timemap } from "../lib/verovio";
import { playMidi, type PlaybackHandle } from "../lib/playback";
import { downloadBlob, exportMxl, exportPdf } from "../lib/export";
import { pushScore } from "../lib/sync";
import { useSession } from "../stores/session";

const session = useSession();
const route = useRoute();
const score = ref<LocalScore | null>(null);
const svgs = ref<string[]>([]);
const notes = ref<ReturnType<typeof parseNotes>>([]);
const playing = ref(false);
const tempo = ref(1);
const metronome = ref(false);
const zoom = ref(1);
const paged = ref(false);
const pageIndex = ref(0);
const tool = ref<AnnotationStroke["tool"]>("pen");
const conflict = ref(false);
let handle: PlaybackHandle | null = null;
let current: AnnotationStroke | null = null;
const canvases: HTMLCanvasElement[] = [];

const visiblePages = computed(() => (paged.value ? score.value?.pages.slice(pageIndex.value, pageIndex.value + 1) || [] : score.value?.pages || []));
const visibleSvgs = computed(() => (paged.value ? svgs.value.slice(pageIndex.value, pageIndex.value + 1) : svgs.value));

onMounted(async () => {
  const id = String(route.params.id);
  score.value = (await getLocalScore(id)) || null;
  if (score.value) await refresh();
});

async function refresh() {
  if (!score.value) return;
  svgs.value = await renderPages(score.value.musicXml);
  notes.value = parseNotes(score.value.musicXml);
}

function setCanvas(el: unknown, index: number) {
  if (el instanceof HTMLCanvasElement) {
    canvases[index] = el;
    el.width = el.parentElement?.clientWidth || 800;
    el.height = el.parentElement?.clientHeight || 1000;
    redraw(index);
  }
}

function redraw(index: number) {
  const canvas = canvases[index];
  const context = canvas?.getContext("2d");
  if (!canvas || !context || !score.value) return;
  context.clearRect(0, 0, canvas.width, canvas.height);
  for (const stroke of score.value.annotations.filter((item) => item.page === index)) {
    context.strokeStyle = stroke.color;
    context.lineWidth = stroke.width;
    context.globalAlpha = stroke.tool === "highlighter" ? 0.35 : 1;
    context.beginPath();
    stroke.points.forEach((point, i) => (i ? context.lineTo(point.x, point.y) : context.moveTo(point.x, point.y)));
    context.stroke();
    if (stroke.tool === "text" && stroke.text) context.fillText(stroke.text, stroke.points[0]?.x || 0, stroke.points[0]?.y || 0);
    context.globalAlpha = 1;
  }
}

function startStroke(event: PointerEvent, page: number) {
  const canvas = canvases[page];
  if (!canvas) return;
  const rect = canvas.getBoundingClientRect();
  current = {
    id: crypto.randomUUID(),
    page,
    tool: tool.value,
    color: tool.value === "highlighter" ? "#e8c872" : "#8a3b12",
    width: tool.value === "highlighter" ? 12 : 2,
    points: [{ x: event.clientX - rect.left, y: event.clientY - rect.top }],
    text: tool.value === "text" ? prompt(session.t("text")) || "" : undefined,
  };
}

function moveStroke(event: PointerEvent, page: number) {
  if (!current) return;
  const canvas = canvases[page];
  if (!canvas) return;
  const rect = canvas.getBoundingClientRect();
  current.points.push({ x: event.clientX - rect.left, y: event.clientY - rect.top });
}

function endStroke() {
  if (!current || !score.value) return;
  score.value.annotations.push(current);
  redraw(current.page);
  current = null;
}

function undo() {
  if (!score.value) return;
  const last = score.value.annotations.pop();
  if (last) redraw(last.page);
}

async function correct(index: number, patch: { pitch?: string; duration?: string; rest?: boolean; voice?: string }) {
  if (!score.value) return;
  score.value.musicXml = applyNoteCorrection(score.value.musicXml, index, patch);
  score.value.status = "draft";
  await refresh();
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
  handle = await playMidi(midi, {
    tempoScale: tempo.value,
    metronome: metronome.value,
    onTick: (ms) => {
      const currentEvent = [...map].reverse().find((event) => event.tstamp <= ms);
      document.querySelectorAll(".highlight").forEach((node) => node.classList.remove("highlight"));
      currentEvent?.on?.forEach((id) => document.getElementById(id)?.classList.add("highlight"));
    },
  });
  playing.value = true;
}

function stopPlay() {
  handle?.stop();
  playing.value = false;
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
.page-wrap, .score-svg { position: relative; margin-bottom: 1rem; }
.annot { position: absolute; inset: 0; width: 100%; height: 100%; }
</style>
