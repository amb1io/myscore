<template>
  <div class="shell" :class="{ reader: isScore }">
    <header v-if="!isScore" class="top">
      <router-link to="/library" class="brand">{{ session.t("app") }}</router-link>
      <nav>
        <router-link to="/library">{{ session.t("library") }}</router-link>
        <router-link to="/import">{{ session.t("import") }}</router-link>
        <router-link to="/credits">{{ session.t("credits") }}</router-link>
        <a href="/source">{{ session.t("source") }}</a>
      </nav>
      <div class="tools">
        <label>
          {{ session.t("language") }}
          <select :value="session.locale" @change="onLocale">
            <option value="pt">Português</option>
            <option value="en">English</option>
          </select>
        </label>
        <button v-if="session.user" class="ghost" @click="session.signOut().then(() => router.push('/auth'))">
          {{ session.t("signOut") }}
        </button>
        <router-link v-else to="/auth">{{ session.t("signIn") }}</router-link>
      </div>
    </header>
    <main :class="{ 'reader-main': isScore }">
      <router-view />
    </main>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted } from "vue";
import { useRoute, useRouter } from "vue-router";
import { useSession } from "./stores/session";
import type { Locale } from "./i18n/messages";

const session = useSession();
const router = useRouter();
const route = useRoute();
const isScore = computed(() => route.path.startsWith("/scores/"));

onMounted(async () => {
  if (!session.ready) await session.boot();
  document.documentElement.lang = session.locale;
});

function onLocale(event: Event) {
  const value = (event.target as HTMLSelectElement).value as Locale;
  void session.setLocale(value);
}
</script>
