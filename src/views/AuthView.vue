<template>
  <section class="card stack" style="max-width: 420px; margin: 2rem auto;">
    <h1>{{ session.t("app") }}</h1>
    <p class="muted">{{ session.t("tagline") }}</p>
    <div class="row">
      <button :class="{ ghost: mode !== 'in' }" @click="mode = 'in'">{{ session.t("signIn") }}</button>
      <button :class="{ ghost: mode !== 'up' }" @click="mode = 'up'">{{ session.t("signUp") }}</button>
    </div>
    <label v-if="mode === 'up'">{{ session.t("name") }}<input v-model="name" /></label>
    <label>{{ session.t("email") }}<input v-model="email" type="email" autocomplete="username" /></label>
    <label>{{ session.t("password") }}<input v-model="password" type="password" autocomplete="current-password" /></label>
    <p class="muted">{{ session.t("socialOff") }}</p>
    <p v-if="error" class="warn">{{ error }}</p>
    <button @click="submit">{{ mode === "in" ? session.t("signIn") : session.t("signUp") }}</button>
  </section>
</template>

<script setup lang="ts">
import { ref } from "vue";
import { useRouter } from "vue-router";
import { authClient } from "../lib/auth";
import { useSession } from "../stores/session";

const session = useSession();
const router = useRouter();
const mode = ref<"in" | "up">("in");
const name = ref("");
const email = ref("");
const password = ref("");
const error = ref("");

async function submit() {
  error.value = "";
  const result =
    mode.value === "in"
      ? await authClient.signIn.email({ email: email.value, password: password.value })
      : await authClient.signUp.email({ email: email.value, password: password.value, name: name.value || email.value });
  if (result.error) {
    error.value = result.error.message || session.t("error");
    return;
  }
  await session.boot();
  await router.push("/library");
}
</script>
