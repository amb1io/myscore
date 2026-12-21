import { createRouter, createWebHistory } from "vue-router";
import AuthView from "./views/AuthView.vue";
import LibraryView from "./views/LibraryView.vue";
import ImportView from "./views/ImportView.vue";
import ScoreView from "./views/ScoreView.vue";
import CreditsView from "./views/CreditsView.vue";
import { useSession } from "./stores/session";

export const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: "/", redirect: "/library" },
    { path: "/auth", component: AuthView },
    { path: "/library", component: LibraryView },
    { path: "/import", component: ImportView },
    { path: "/scores/:id", component: ScoreView },
    { path: "/credits", component: CreditsView },
  ],
});

router.beforeEach(async (to) => {
  const session = useSession();
  if (!session.ready) await session.boot();
  if (!session.user && to.path !== "/auth" && to.path !== "/credits") return "/auth";
  if (session.user && to.path === "/auth") return "/library";
  return true;
});
