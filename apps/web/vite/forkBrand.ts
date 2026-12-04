// Fork brand, applied to upstream's client bundles at build time so upstream copy stays untouched.
import type { Plugin } from "vite-plus";

const FORK_PRODUCT_NAME = "Nexus";
const UPSTREAM_PRODUCT_NAME = "T3 Code";

const rebrand = (text: string) => text.replaceAll(UPSTREAM_PRODUCT_NAME, FORK_PRODUCT_NAME);

/**
 * Rewrites "T3 Code" to the fork's name in client modules, translation catalogs and index.html.
 * Runs after other plugins, so i18n hashes are taken from upstream's source strings and the
 * catalogs still match. Tests see upstream's text, so upstream's assertions keep passing.
 */
export function forkBrandPlugin(): Plugin {
  return {
    name: "fork:brand",
    enforce: "post",
    apply: () => process.env.VITEST === undefined,
    transform(code, id) {
      if (id.includes("/node_modules/") || !code.includes(UPSTREAM_PRODUCT_NAME)) return null;
      return { code: rebrand(code), map: null };
    },
    transformIndexHtml: (html) => rebrand(html),
  };
}
