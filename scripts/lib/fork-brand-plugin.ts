// Fork: rewrites upstream's name for the product and its data folder in the bundled server and
// desktop main process, so upstream's copy stays untouched in source. Runs from source (dev,
// tests) keep upstream's text. The web app has its own copy of this in apps/web/vite/forkBrand.ts.
const REPLACEMENTS = [
  ["T3 home (~/.t3 by default)", "Nexus home (~/.nexus by default)"],
  ["T3 home", "Nexus home"],
  ["T3 Code", "Nexus"],
] as const;

export function forkBrandBundlePlugin() {
  return {
    name: "fork:brand",
    transform(code: string, id: string) {
      if (id.includes("/node_modules/")) return null;
      if (!REPLACEMENTS.some(([upstream]) => code.includes(upstream))) return null;
      return {
        code: REPLACEMENTS.reduce((text, [from, to]) => text.replaceAll(from, to), code),
        map: null,
      };
    },
  };
}
