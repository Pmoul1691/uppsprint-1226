import { reactRouter } from "@react-router/dev/vite";
import { defineConfig } from "vite";
import path from "path";

// Vite config for the marketing SSG island ONLY. craco/CRA does not read this
// file, so it has no effect on the existing dev server or production build.
export default defineConfig({
  plugins: [reactRouter()],
  resolve: {
    alias: [
      {
        // Imported CRA screens must not overwrite RR7's authoritative head
        // during hydration or client navigation. CRA keeps its own component.
        find: /^(?:.*\/)?MetaDescription(?:\.jsx)?$/,
        replacement: path.resolve(process.cwd(), "marketing/HeadMetadataOwnedByRouter.tsx"),
      },
      { find: "@", replacement: path.resolve(process.cwd(), "src") },
    ],
  },
  // CRA-style env vars are compile-time literals here. The island is served
  // same-origin by FastAPI, so the backend URL is the empty string (relative
  // `/api/...`). Define only the specific keys the imported components read.
  define: {
    "process.env.REACT_APP_BACKEND_URL": JSON.stringify(""),
    "process.env.REACT_APP_SENTRY_DSN": JSON.stringify(""),
    "process.env.NODE_ENV": JSON.stringify("production"),
  },
});
