import { defineStore } from "pinia";
import { authClient } from "../lib/auth";
import { messages, type Locale, type MessageKey } from "../i18n/messages";
import { clearLocalScores } from "../lib/db";
import { api } from "../lib/sync";

export const useSession = defineStore("session", {
  state: () => ({
    locale: (localStorage.getItem("myscore-locale") as Locale) || "pt",
    user: null as null | { id: string; email: string; name: string },
    ready: false,
  }),
  getters: {
    t: (state) => {
      return (key: MessageKey) => messages[state.locale][key];
    },
  },
  actions: {
    async boot() {
      const session = await authClient.getSession();
      this.user = session.data?.user
        ? { id: session.data.user.id, email: session.data.user.email, name: session.data.user.name }
        : null;
      if (this.user) {
        const stored = localStorage.getItem("myscore-locale");
        try {
          if (stored === "en" || stored === "pt") {
            this.locale = stored;
            await api("/api/prefs", {
              method: "PUT",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ locale: stored }),
            });
          } else {
            const prefs = await api<{ locale: Locale }>("/api/prefs");
            if (prefs.locale === "en" || prefs.locale === "pt") this.locale = prefs.locale;
          }
        } catch {
          /* offline */
        }
      }
      this.ready = true;
    },
    async setLocale(locale: Locale) {
      this.locale = locale;
      localStorage.setItem("myscore-locale", locale);
      document.documentElement.lang = locale;
      if (this.user) {
        try {
          await api("/api/prefs", {
            method: "PUT",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ locale }),
          });
        } catch {
          /* offline */
        }
      }
    },
    async signOut() {
      await authClient.signOut();
      await clearLocalScores();
      this.user = null;
    },
  },
});
