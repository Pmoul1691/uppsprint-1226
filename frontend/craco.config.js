// craco.config.js
const path = require("path");
require("dotenv").config();

// Check if we're in development/preview mode (not production build)
// Craco sets NODE_ENV=development for start, NODE_ENV=production for build
const isDevServer = process.env.NODE_ENV !== "production";

// Environment variable overrides
const config = {
  enableHealthCheck: process.env.ENABLE_HEALTH_CHECK === "true",
  enableVisualEdits: isDevServer, // Only enable during dev server
};

// Conditionally load visual edits modules only in dev mode
let setupDevServer;
let babelMetadataPlugin;

if (config.enableVisualEdits) {
  setupDevServer = require("./plugins/visual-edits/dev-server-setup");
  babelMetadataPlugin = require("./plugins/visual-edits/babel-metadata-plugin");
}

// Conditionally load health check modules only if enabled
let WebpackHealthPlugin;
let setupHealthEndpoints;
let healthPluginInstance;

if (config.enableHealthCheck) {
  WebpackHealthPlugin = require("./plugins/health-check/webpack-health-plugin");
  setupHealthEndpoints = require("./plugins/health-check/health-endpoints");
  healthPluginInstance = new WebpackHealthPlugin();
}

const webpackConfig = {
  eslint: {
    configure: {
      extends: ["plugin:react-hooks/recommended"],
      rules: {
        "react-hooks/rules-of-hooks": "error",
        "react-hooks/exhaustive-deps": "warn",
      },
    },
  },
  webpack: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
    },
    configure: (webpackConfig) => {
      // Add ignored patterns to reduce watched directories
        webpackConfig.watchOptions = {
          ...webpackConfig.watchOptions,
          ignored: [
            '**/node_modules/**',
            '**/.git/**',
            '**/build/**',
            '**/dist/**',
            '**/coverage/**',
            '**/public/**',
        ],
      };

      // --- Production bundle tuning: force heavy libs into their own async vendor
      // chunks so the main entry stays lean for landing-page cold loads. ---
      if (process.env.NODE_ENV === "production" && webpackConfig.optimization) {
        webpackConfig.optimization.splitChunks = {
          chunks: "all",
          minSize: 20000,
          cacheGroups: {
            framerMotion: {
              test: /[\\/]node_modules[\\/](framer-motion|motion-dom|motion-utils)[\\/]/,
              name: "framer-motion",
              chunks: "async",
              priority: 30,
              reuseExistingChunk: true,
              enforce: true,
            },
            sentry: {
              test: /[\\/]node_modules[\\/]@sentry[\\/]/,
              name: "sentry",
              chunks: "async",
              priority: 30,
              reuseExistingChunk: true,
              enforce: true,
            },
            livekit: {
              test: /[\\/]node_modules[\\/](livekit-client|@livekit)[\\/]/,
              name: "livekit",
              chunks: "async",
              priority: 30,
              reuseExistingChunk: true,
              enforce: true,
            },
            fullcalendar: {
              test: /[\\/]node_modules[\\/]@fullcalendar[\\/]/,
              name: "fullcalendar",
              chunks: "async",
              priority: 30,
              reuseExistingChunk: true,
              enforce: true,
            },
            recharts: {
              test: /[\\/]node_modules[\\/](recharts|d3-[\w-]+|victory-vendor)[\\/]/,
              name: "recharts",
              chunks: "async",
              priority: 30,
              reuseExistingChunk: true,
              enforce: true,
            },
            radix: {
              test: /[\\/]node_modules[\\/]@radix-ui[\\/]/,
              name: "radix",
              chunks: "async",
              priority: 25,
              reuseExistingChunk: true,
            },
            // React + react-dom stay in main (small after gzip, used on every page).
            // Other vendor: bucket the rest into a shared async chunk.
            vendor: {
              test: /[\\/]node_modules[\\/]/,
              name: "vendor",
              chunks: "async",
              priority: 10,
              reuseExistingChunk: true,
              minChunks: 2,
            },
          },
        };
      }

      // Add health check plugin to webpack if enabled
      if (config.enableHealthCheck && healthPluginInstance) {
        webpackConfig.plugins.push(healthPluginInstance);
      }
      return webpackConfig;
    },
  },
};

// Only add babel metadata plugin during dev server
if (config.enableVisualEdits && babelMetadataPlugin) {
  webpackConfig.babel = {
    plugins: [babelMetadataPlugin],
  };
}

webpackConfig.devServer = (devServerConfig) => {
  // Apply visual edits dev server setup only if enabled
  if (config.enableVisualEdits && setupDevServer) {
    devServerConfig = setupDevServer(devServerConfig);
  }

  // CRA 5 still emits webpack-dev-server 4's removed before/after callbacks.
  // Preserve their ordering through the supported setupMiddlewares hook so the
  // patched webpack-dev-server release can run without dropping CRA middleware.
  const beforeSetup = devServerConfig.onBeforeSetupMiddleware;
  const afterSetup = devServerConfig.onAfterSetupMiddleware;
  const configuredSetupMiddlewares = devServerConfig.setupMiddlewares;
  delete devServerConfig.onBeforeSetupMiddleware;
  delete devServerConfig.onAfterSetupMiddleware;
  const httpsConfig = devServerConfig.https;
  delete devServerConfig.https;
  devServerConfig.server = httpsConfig
    ? {
        type: "https",
        ...(typeof httpsConfig === "object" ? { options: httpsConfig } : {}),
      }
    : "http";
  devServerConfig.setupMiddlewares = (middlewares, devServer) => {
    const configuredMiddlewares = configuredSetupMiddlewares
      ? configuredSetupMiddlewares(middlewares, devServer)
      : middlewares;

    const captureAppMiddleware = (setup, phase) => {
      if (!setup) {
        return [];
      }
      const captured = [];
      const originalUse = devServer.app.use;
      devServer.app.use = (...args) => {
        const path = typeof args[0] === "string" ? args.shift() : undefined;
        args.forEach((middleware, index) => {
          captured.push({
            name: `cra-${phase}-${captured.length + index}`,
            ...(path ? { path } : {}),
            middleware,
          });
        });
        return devServer.app;
      };
      try {
        setup(devServer);
      } finally {
        devServer.app.use = originalUse;
      }
      return captured;
    };

    return [
      ...captureAppMiddleware(beforeSetup, "before"),
      ...configuredMiddlewares,
      ...captureAppMiddleware(afterSetup, "after"),
    ];
  };

  // --- Replit environment setup ---
  // The preview is served through a proxied iframe, so the dev server must
  // accept requests from any host. Bind to 0.0.0.0 and proxy API requests to
  // the FastAPI backend running on localhost:8000 so the frontend can use
  // same-origin relative URLs.
  devServerConfig.allowedHosts = "all";
  devServerConfig.host = "0.0.0.0";
  devServerConfig.client = {
    ...(devServerConfig.client || {}),
    webSocketURL: "auto://0.0.0.0:0/ws",
  };
  // The visual-edits dev-server setup registers a global `express.json()` body
  // parser (plugins/visual-edits/dev-server-setup.js). It consumes the request
  // body stream of every `application/json` request — including proxied `/api`
  // calls — so without re-streaming, body-carrying methods (PUT/PATCH/POST that
  // the backend actually reads) hang forever: the proxy forwards the headers
  // (with Content-Length) but no body bytes, and FastAPI blocks on the body.
  // `fixRequestBody` re-writes the already-parsed body onto the proxied request.
  // It is a no-op when the body wasn't consumed (GET, body-less handlers).
  const { fixRequestBody } = require("http-proxy-middleware");
  devServerConfig.proxy = [
    {
      context: ["/api", "/downloads/your-first-day-with-your-other-brain.pdf"],
      target: "http://localhost:8000",
      changeOrigin: true,
      on: {
        proxyReq: fixRequestBody,
      },
    },
  ];

  // Add health check endpoints if enabled
  if (config.enableHealthCheck && setupHealthEndpoints && healthPluginInstance) {
    const originalSetupMiddlewares = devServerConfig.setupMiddlewares;

    devServerConfig.setupMiddlewares = (middlewares, devServer) => {
      // Call original setup if exists
      if (originalSetupMiddlewares) {
        middlewares = originalSetupMiddlewares(middlewares, devServer);
      }

      // Setup health endpoints
      setupHealthEndpoints(devServer, healthPluginInstance);

      return middlewares;
    };
  }

  return devServerConfig;
};

// Mirror the webpack `@` → src alias for Jest so tests can import modules that
// use `@/…` paths (e.g. `@/lib/toast`). Without this, importing any such module
// under `craco test` fails to resolve. Scoped to test resolution only.
webpackConfig.jest = {
  configure: (jestConfig) => {
    jestConfig.moduleNameMapper = {
      ...(jestConfig.moduleNameMapper || {}),
      '^@/(.*)$': '<rootDir>/src/$1',
    };
    return jestConfig;
  },
};

module.exports = webpackConfig;
