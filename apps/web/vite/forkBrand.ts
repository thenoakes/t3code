// Fork brand, applied to upstream's client bundles at build time so upstream copy stays untouched.
import type { Plugin } from "vite-plus";

// Specific phrases first. The CLI phrases cover the desktop command in Settings → About, which
// Nexus installs as `nexus`; `t3` elsewhere names a remote server's CLI and stays.
const REPLACEMENTS = [
  ["T3 home (~/.t3 by default)", "Nexus home (~/.nexus by default)"],
  ["the T3 home folder", "the Nexus folder (~/.nexus)"],
  ["T3 home", "Nexus home"],
  ['"t3 command"', '"nexus command"'],
  ["The t3 command is unavailable", "The nexus command is unavailable"],
  ["load the t3 command state", "load the nexus command state"],
  ["CLI as `t3`", "CLI as `nexus`"],
  ["Another t3 at", "Another nexus at"],
  ["to run \\`t3\\`", "to run \\`nexus\\`"],
  ["to run `t3`", "to run `nexus`"],
  ["T3 Code", "Nexus"],
] as const;

const rebrand = (text: string) =>
  REPLACEMENTS.reduce((result, [from, to]) => result.replaceAll(from, to), text);

/**
 * Rewrites upstream's name for the product and its data folder in client modules, translation
 * catalogs and index.html. Runs after other plugins, so i18n hashes are taken from upstream's
 * source strings and the catalogs still match. Tests see upstream's text, so upstream's
 * assertions keep passing.
 */
export function forkBrandPlugin(): Plugin {
  return {
    name: "fork:brand",
    enforce: "post",
    apply: () => process.env.VITEST === undefined,
    transform(code, id) {
      if (id.includes("/node_modules/")) return null;
      // Holds both names on purpose.
      if (id.includes("/packages/shared/src/forkBrand.ts")) return null;
      if (!REPLACEMENTS.some(([upstream]) => code.includes(upstream))) return null;
      return { code: rebrand(code), map: null };
    },
    transformIndexHtml: (html) => rebrand(html),
  };
}
