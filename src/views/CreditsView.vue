<template>
  <section class="card stack">
    <h1>{{ session.t("creditsTitle") }}</h1>
    <p>{{ session.t("agplOffer") }} <a href="https://github.com/amb1io/myscore">github.com/amb1io/myscore</a>.</p>
    <ul>
      <li>Usa homr (https://github.com/liebharc/homr), licenciado sob AGPL-3.0. / Uses homr, AGPL-3.0.</li>
      <li>Pesos do homr / homr weights: CC BY-SA 4.0.</li>
      <li>homr-rs (https://github.com/pzfreo/homr-rs): AGPL-3.0.</li>
      <li>homr-web (https://github.com/jymen/homr-web): AGPL-3.0.</li>
      <li>Verovio: LGPL-3.0, used unmodified.</li>
      <li>musicxml-player (https://github.com/infojunkie/musicxml-player), GPL-3.0-only. A tela da partitura usa o renderizador Verovio e o cursor de reprodução desse projeto. / The score screen uses that project's Verovio renderer and playback cursor.</li>
      <li>Vue, Vite, Pinia, Vue Router, Better Auth, PDF.js, ONNX Runtime Web: permissive licenses, with copyright notices in node packages.</li>
      <li>Cloudflare Workers AI Moondream 3.1: subject to the model terms.</li>
      <li>Playback uses the Web Audio API with a built-in oscillator voice.</li>
    </ul>
  </section>
</template>

<script setup lang="ts">
import { useSession } from "../stores/session";
const session = useSession();
</script>
