<template>
  <section class="stack">
    <div class="row">
      <h1>{{ session.t("library") }}</h1>
      <router-link class="button" to="/import">{{ session.t("import") }}</router-link>
    </div>
    <p v-if="offline" class="muted">{{ session.t("offline") }}</p>
    <p v-if="!scores.length" class="muted">{{ session.t("emptyLibrary") }}</p>
    <article v-for="score in scores" :key="score.id" class="card row" style="justify-content: space-between;">
      <div>
        <strong>{{ score.title }}</strong>
        <div class="muted">{{ score.status === "reviewed" ? session.t("reviewed") : session.t("draft") }} · {{ score.sourceName }}</div>
      </div>
      <router-link :to="`/scores/${score.id}`">{{ session.t("open") }}</router-link>
    </article>
  </section>
</template>

<script setup lang="ts">
import { onMounted, ref } from "vue";
import { listLocalScores, type LocalScore } from "../lib/db";
import { pullLibrary, syncDirty } from "../lib/sync";
import { useSession } from "../stores/session";

const session = useSession();
const scores = ref<LocalScore[]>([]);
const offline = ref(false);

onMounted(async () => {
  try {
    await pullLibrary();
    await syncDirty();
  } catch {
    offline.value = true;
  }
  scores.value = await listLocalScores();
});
</script>
