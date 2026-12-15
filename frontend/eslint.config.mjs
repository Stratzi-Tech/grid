import { defineConfig } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";

export default defineConfig([
  ...nextVitals,
  {
    rules: {
      "react/no-unescaped-entities": "off",
      "no-console": ["error", { allow: ["warn", "error"] }],
      // New in eslint-config-next 16 (react-hooks v7 React Compiler rules, and one @next rule).
      // Off so the Next 16 upgrade keeps the same lint findings as before; adopting them is
      // its own change, as most hits need code fixes.
      "react-hooks/set-state-in-effect": "off",
      "react-hooks/immutability": "off",
      "react-hooks/refs": "off",
      "react-hooks/static-components": "off",
      "react-hooks/purity": "off",
      "@next/next/no-location-assign-relative-destination": "off",
    },
  },
]);
