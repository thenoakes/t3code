// Fork: rewrites "T3 Code" to the fork's product name in the bundled server and desktop main
// process, so upstream's copy stays untouched in source. Runs from source (dev, tests) keep
// upstream's text. The web app has its own copy of this in apps/web/vite/forkBrand.ts.
const FORK_PRODUCT_NAME = "Nexus";
const UPSTREAM_PRODUCT_NAME = "T3 Code";

export function forkBrandBundlePlugin() {
  return {
    name: "fork:brand",
    transform(code: string, id: string) {
      if (id.includes("/node_modules/") || !code.includes(UPSTREAM_PRODUCT_NAME)) return null;
      return { code: code.replaceAll(UPSTREAM_PRODUCT_NAME, FORK_PRODUCT_NAME), map: null };
    },
  };
}
