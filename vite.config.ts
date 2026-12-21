import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";

export default defineConfig({
  plugins: [vue()],
  worker: { format: "es" },
  optimizeDeps: {
    exclude: ["homr-web", "onnxruntime-web", "verovio"],
    include: ["homr-web > @techstark/opencv-js"],
  },
  build: {
    target: "es2022",
    sourcemap: false,
  },
  server: {
    proxy: {
      "/api": "http://127.0.0.1:8787",
      "/models": "http://127.0.0.1:8787",
      "/source": "http://127.0.0.1:8787",
    },
  },
});
