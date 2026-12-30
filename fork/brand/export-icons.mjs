// Renders every app and web icon from fork/brand/icon-source.webp into the files upstream's
// build already reads (scripts/lib/brand-assets.ts), so no build code changes.
// Upstream's `vp run icons:export` / `icons:check` work from Icon Composer projects and do not
// apply to this fork. Needs Xcode 26 or newer for the asset catalogs. Run from the repository root: node fork/brand/export-icons.mjs
import * as NodeChildProcess from "node:child_process";
import * as NodeFSP from "node:fs/promises";
import * as NodeModule from "node:module";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

const root = NodePath.resolve(import.meta.dirname, "../..");
const sharp = NodeModule.createRequire(NodePath.join(root, "scripts/package.json"))("sharp");
const source = NodePath.join(root, "fork/brand/icon-source.webp");

const CORNER_RADIUS = 0.225;
const WINDOWS_ICON_SIZES = [16, 24, 32, 48, 64, 128, 256];
const FAVICON_ICO_SIZES = [16, 32, 48];
// Below this size the full artwork turns to mush, so small renditions zoom in on the figure.
const SMALL_ICON_SIZE = 48;
const SMALL_ICON_ZOOM = 0.72;

const VARIANTS = [
  { dir: "assets/prod", app: "black", web: "t3-black" },
  { dir: "assets/nightly", app: "nightly", web: "nightly" },
  { dir: "assets/dev", app: "blueprint", web: "blueprint" },
];

const roundedMask = (size) =>
  Buffer.from(
    `<svg width="${size}" height="${size}"><rect width="${size}" height="${size}" rx="${size * CORNER_RADIUS}" fill="#fff"/></svg>`,
  );

async function artwork(size) {
  const image = sharp(source);
  if (size > SMALL_ICON_SIZE) return image.resize(size, size, { kernel: "lanczos3" });
  const { width } = await image.metadata();
  const crop = Math.round(width * SMALL_ICON_ZOOM);
  const offset = Math.round((width - crop) / 2);
  return image
    .extract({ left: offset, top: offset, width: crop, height: crop })
    .resize(size, size, { kernel: "lanczos3" });
}

async function roundedIcon(size) {
  const art = await (await artwork(size)).png().toBuffer();
  return sharp(art)
    .composite([{ input: roundedMask(size), blend: "dest-in" }])
    .png()
    .toBuffer();
}

// Classic macOS safe area: an 824px body inset 100px on a 1024px canvas, with a soft shadow.
async function macIcon() {
  const canvas = 1024;
  const body = 824;
  const inset = (canvas - body) / 2;
  const shadow = await sharp({
    create: { width: canvas, height: canvas, channels: 4, background: "#0000" },
  })
    .composite([
      {
        input: Buffer.from(
          `<svg width="${canvas}" height="${canvas}"><rect x="${inset}" y="${inset + 12}" width="${body}" height="${body}" rx="${body * CORNER_RADIUS}" fill="#000" fill-opacity="0.35"/></svg>`,
        ),
      },
    ])
    .blur(14)
    .png()
    .toBuffer();
  return sharp(shadow)
    .composite([{ input: await roundedIcon(body), left: inset, top: inset }])
    .png()
    .toBuffer();
}

function encodeIco(images) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);
  const entries = [];
  let offset = 6 + images.length * 16;
  for (const { size, contents } of images) {
    const entry = Buffer.alloc(16);
    entry.writeUInt8(size >= 256 ? 0 : size, 0);
    entry.writeUInt8(size >= 256 ? 0 : size, 1);
    entry.writeUInt16LE(1, 4);
    entry.writeUInt16LE(32, 6);
    entry.writeUInt32LE(contents.length, 8);
    entry.writeUInt32LE(offset, 12);
    offset += contents.length;
    entries.push(entry);
  }
  return Buffer.concat([header, ...entries, ...images.map((image) => image.contents)]);
}

const ico = async (sizes) =>
  encodeIco(
    await Promise.all(sizes.map(async (size) => ({ size, contents: await roundedIcon(size) }))),
  );

const rendered = {
  mac: await macIcon(),
  full: await roundedIcon(1024),
  appleTouch: await roundedIcon(180),
  icon192: await roundedIcon(192),
  icon512: await roundedIcon(512),
  favicon16: await roundedIcon(16),
  favicon32: await roundedIcon(32),
  faviconIco: await ico(FAVICON_ICO_SIZES),
  windowsIco: await ico(WINDOWS_ICON_SIZES),
};

const outputs = [];
for (const { dir, app, web } of VARIANTS) {
  outputs.push(
    [`${dir}/${app}-macos-1024.png`, rendered.mac],
    [`${dir}/${app}-universal-1024.png`, rendered.full],
    [`${dir}/${app}-ios-1024.png`, rendered.full],
    [`${dir}/${web}-windows.ico`, rendered.windowsIco],
    [`${dir}/${web}-web-favicon.ico`, rendered.faviconIco],
    [`${dir}/${web}-web-favicon-16x16.png`, rendered.favicon16],
    [`${dir}/${web}-web-favicon-32x32.png`, rendered.favicon32],
    [`${dir}/${web}-web-apple-touch-180.png`, rendered.appleTouch],
    [`${dir}/${web}-web-icon-192x192.png`, rendered.icon192],
    [`${dir}/${web}-web-icon-512x512.png`, rendered.icon512],
  );
}
outputs.push(
  ["apps/web/public/favicon.ico", rendered.faviconIco],
  ["apps/web/public/favicon-16x16.png", rendered.favicon16],
  ["apps/web/public/favicon-32x32.png", rendered.favicon32],
  ["apps/web/public/apple-touch-icon.png", rendered.appleTouch],
  ["apps/web/public/icon-192x192.png", rendered.icon192],
  ["apps/web/public/icon-512x512.png", rendered.icon512],
);

// macOS 26 and newer draw the app from this catalog and ignore the .icns. The artwork fills the
// icon as one flat layer, and macOS adds the shape and shadow.
async function assetCatalog() {
  const work = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "nexus-icon-"));
  try {
    const project = NodePath.join(work, "app-icon.icon");
    const compiled = NodePath.join(work, "compiled");
    await NodeFSP.mkdir(NodePath.join(project, "Assets"), { recursive: true });
    await NodeFSP.mkdir(compiled);
    await sharp(source).png().toFile(NodePath.join(project, "Assets/artwork.png"));
    await NodeFSP.writeFile(
      NodePath.join(project, "icon.json"),
      JSON.stringify({
        fill: { solid: "srgb:0.04314,0.05882,0.10196,1.00000" },
        groups: [
          {
            layers: [{ "image-name": "artwork.png", name: "Artwork", glass: false }],
            shadow: { kind: "none", opacity: 0 },
            specular: false,
            translucency: { enabled: false, value: 0 },
          },
        ],
        "supported-platforms": { squares: "shared" },
      }),
    );
    NodeChildProcess.execFileSync(
      "xcrun",
      [
        "actool",
        project,
        "--compile",
        compiled,
        "--platform",
        "macosx",
        "--minimum-deployment-target",
        "13.0",
        "--app-icon",
        "app-icon",
        "--output-partial-info-plist",
        NodePath.join(work, "partial.plist"),
      ],
      { stdio: ["ignore", "ignore", "inherit"] },
    );
    return await NodeFSP.readFile(NodePath.join(compiled, "Assets.car"));
  } finally {
    await NodeFSP.rm(work, { recursive: true, force: true });
  }
}
const catalog = await assetCatalog();
outputs.push(["assets/prod/Assets.car", catalog], ["assets/nightly/Assets.car", catalog]);

for (const [file, contents] of outputs) {
  await NodeFSP.writeFile(NodePath.join(root, file), contents);
}
console.log(`Wrote ${outputs.length} icon files.`);
