<template>
  <section class="card stack">
    <h1>{{ session.t("importTitle") }}</h1>
    <p>{{ session.t("importHint") }}</p>
    <p class="warn">{{ session.t("importWarn") }}</p>
    <input type="file" accept=".pdf,.png,.jpg,.jpeg,.webp,.tif,.tiff,.heic,application/pdf,image/*" @change="onFile" />
    <label class="row">
      {{ session.t("camera") }}
      <input type="file" accept="image/*" capture="environment" @change="onFile" />
    </label>
    <p v-if="message" :class="rejected ? 'warn' : 'muted'">{{ message }}</p>
    <p v-if="progress" class="muted">{{ progress }}</p>
  </section>
</template>

<script setup lang="ts">
import { ref } from "vue";
import { useRouter } from "vue-router";
import { inspectImportFile } from "../lib/files";
import { blobToDataUrl, imageFileToPng, rasterizePdf } from "../lib/pdf";
import { emptyMusicXml } from "../lib/musicxml";
import { putLocalScore } from "../lib/db";
import { pushScore } from "../lib/sync";
import { useSession } from "../stores/session";

const session = useSession();
const router = useRouter();
const message = ref("");
const progress = ref("");
const rejected = ref(false);

async function onFile(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;
  rejected.value = false;
  const check = await inspectImportFile(file);
  if (!check.ok || !check.kind) {
    rejected.value = true;
    message.value = session.t("rejected");
    return;
  }
  message.value = "";
  progress.value = session.t("recognizing");
  try {
    const pages = check.kind === "pdf" ? await rasterizePdf(file) : [await imageFileToPng(file).catch(() => file)];
    const pageUrls = await Promise.all(pages.map((page) => blobToDataUrl(page)));
    const id = crypto.randomUUID();
    const score = {
      id,
      title: file.name,
      status: "draft" as const,
      sourceKind: check.kind,
      sourceName: file.name,
      recognitionEngine: null,
      version: 1,
      musicXml: emptyMusicXml(file.name),
      pages: pageUrls,
      annotations: [],
      report: "pending",
      updatedAt: new Date().toISOString(),
      dirty: true,
    };
    await putLocalScore(score);
    void pushScore(score)
      .then(() => fetch(`/api/scores/${id}/source`, { method: "PUT", credentials: "include", body: file }))
      .catch(() => undefined);
    await router.replace(`/scores/${id}`);
  } catch (error) {
    rejected.value = true;
    message.value = error instanceof Error ? error.message : session.t("error");
  } finally {
    progress.value = "";
  }
}
</script>
