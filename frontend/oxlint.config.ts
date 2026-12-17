import { defineConfig } from "oxlint";

export default defineConfig({
  plugins: ["typescript", "unicorn", "oxc", "react", "jsx-a11y", "vitest", "eslint"],
  env: {
    browser: true,
    node: true,
  },
  settings: {
    react: {
      version: "19.3.1",
    },
  },
  ignorePatterns: ["dist/**", "src/generated/**"],
  options: {
    denyWarnings: true,
    reportUnusedDisableDirectives: "error",
  },
  jsPlugins: ["eslint-plugin-react-you-might-not-need-an-effect"],
  rules: {
    "eslint/no-restricted-globals": [
      "error",
      {
        globals: [
          { name: "fetch", message: "Use generated API operations instead of raw fetch." },
          {
            name: "XMLHttpRequest",
            message: "Use generated API operations instead of raw XMLHttpRequest.",
          },
        ],
        checkGlobalObject: true,
      },
    ],
    "eslint/no-restricted-imports": [
      "error",
      {
        patterns: [
          {
            group: [
              "@/generated/api/client/**",
              "@/generated/api/client.gen",
              "**/generated/api/client/**",
              "**/generated/api/client.gen",
            ],
            message:
              "Use generated operation functions; only lib/apiClient.ts may configure transport.",
          },
        ],
      },
    ],
  },
  overrides: [
    {
      files: ["**/*.tsx"],
      rules: {
        "react-you-might-not-need-an-effect/no-derived-state": "error",
        "react-you-might-not-need-an-effect/no-chain-state-updates": "error",
        "react-you-might-not-need-an-effect/no-event-handler": "error",
        "react-you-might-not-need-an-effect/no-adjust-state-on-prop-change": "error",
        "react-you-might-not-need-an-effect/no-reset-all-state-on-prop-change": "error",
        "react-you-might-not-need-an-effect/no-pass-live-state-to-parent": "error",
        "react-you-might-not-need-an-effect/no-pass-data-to-parent": "error",
        "react-you-might-not-need-an-effect/no-external-store-subscription": "error",
        "react-you-might-not-need-an-effect/no-initialize-state": "error",
      },
    },
    {
      files: ["src/lib/apiClient.ts"],
      rules: {
        "eslint/no-restricted-imports": "off",
      },
    },
    {
      files: ["**/*.test.ts", "**/*.test.tsx"],
      rules: {
        "eslint/no-restricted-globals": "off",
      },
    },
  ],
});
