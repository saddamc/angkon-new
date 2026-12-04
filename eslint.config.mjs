// Next.js 16 ships eslint-config-next as native ESLint flat config, so we
// import the shared configs directly. (The old FlatCompat wrapper crashed
// with a "circular structure" error under ESLint 9 + config-next 16.)
import nextCoreWebVitals from "eslint-config-next/core-web-vitals";
import nextTypescript from "eslint-config-next/typescript";

const eslintConfig = [
  ...nextCoreWebVitals,
  ...nextTypescript,
  {
    rules: {
      "react-hooks/set-state-in-effect": "off",
      "react-hooks/immutability": "off",
      "react-hooks/globals": "off",
      "react-hooks/incompatible-library": "off",
      "react-hooks/refs": "warn",
      "@typescript-eslint/no-explicit-any": "warn",
      "@typescript-eslint/no-unused-vars": [
        "warn",
        {
          argsIgnorePattern: "^_",
          varsIgnorePattern: "^_",
          caughtErrorsIgnorePattern: "^_",
        },
      ],
      "@next/next/no-img-element": "warn",
    },
  },
  {
    // src/server is server-only. Client-facing code may import its types, but
    // never its runtime code. Shared pure logic belongs in src/lib.
    files: [
      "src/components/**/*.{ts,tsx}",
      "src/hooks/**/*.{ts,tsx}",
      "src/store/**/*.{ts,tsx}",
      "src/lib/**/*.{ts,tsx}",
    ],
    rules: {
      "@typescript-eslint/no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["@/server/**"],
              allowTypeImports: true,
              message:
                "src/server is server-only. Import only types here, or move shared pure code into src/lib.",
            },
          ],
        },
      ],
    },
  },
  {
    ignores: [
      "node_modules/**",
      ".next/**",
      "out/**",
      "build/**",
      "next-env.d.ts",
      ".eslint-output.json",
      // Generated artefacts — never hand-written, never worth linting.
      "playwright-report/**",
      "test-results/**",
      "coverage/**",
      "scripts/**",
      "tests/**",
      // Local-only folders (git-ignored): reference copies of other projects,
      // scratch work and backups. Never part of this app.
      "ShaplaTrade/**",
      "PH-Health-Care/**",
      "scratch/**",
      "backups/**",
    ],
  },
];

export default eslintConfig;

