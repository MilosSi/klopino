// Generates every raster/vector brand asset used by the apps from the single
// master mark `docs/brand/klopino-mark.svg` (the Klopino sandwich). Deterministic — both this
// script and its outputs are committed. Re-run after changing the master:
//   node scripts/generate-brand-assets.mjs
//
// Outputs (all paths relative to the repo root):
//   apps/web/public/favicon.svg                       terracotta tile, cream mark
//   apps/web/src/assets/klopino-mark.png              256², terracotta mark, no background (shell/sidebar)
//   apps/web/public/email/klopino-znak.png            256², terracotta mark (transactional email header)
//   apps/web/public/email/klopino-znak-krem.png       256², cream mark (email header on terracotta)
//   apps/website/public/favicon.png                   256², same tile
//   apps/website/app/images/klopino-znak-krem.png     256², cream tile, terracotta mark (nav/footer)
//   apps/website/app/images/klopino-znak-transparent.png  256², terracotta mark, no background
//   apps/mobile/assets/images/klopino-znak-krem.png   same as website (login hero)
//   apps/mobile/assets/images/klopino-znak-transparent.png
//   apps/mobile/assets/images/icon.png                1024², iOS/app icon (terracotta, cream mark)
//   apps/mobile/assets/images/android-icon-foreground.png   1024², cream mark inside the adaptive safe zone
//   apps/mobile/assets/images/android-icon-background.png   1024², solid terracotta
//   apps/mobile/assets/images/android-icon-monochrome.png   1024², opaque mark (system recolours it)
//   apps/mobile/assets/images/splash-icon.png         512², terracotta mark on transparent (cream splash)
//   apps/mobile/assets/images/favicon.png             48², tile
//   apps/website/public/og-image.png                  1200×630 lock-up + tagline (Bitter from @expo-google-fonts)
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import sharp from 'sharp';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const MASTER = readFileSync(join(ROOT, 'docs', 'brand', 'klopino-mark.svg'), 'utf8');

const TERRACOTTA = '#C7572F';
const CREAM = '#FBF6EE';

/** The master's <path> and viewBox, so it can be placed inside a composed SVG. */
const viewBox = MASTER.match(/viewBox="([^"]+)"/)[1]
  .split(' ')
  .map(Number);
const pathD = MASTER.match(/<path d="([^"]+)"/)[1];

/**
 * A 100×100 SVG: optional rounded tile, the mark centred and scaled to
 * `scale` of the canvas.
 */
function compose({ tile = null, mark, scale, radius = 22 }) {
  const [vx, vy, vw, vh] = viewBox;
  const s = (100 * scale) / vw;
  const tx = 50 - (vx + vw / 2) * s;
  const ty = 50 - (vy + vh / 2) * s;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
${tile ? `  <rect width="100" height="100" rx="${radius}" fill="${tile}"/>\n` : ''}  <path fill="${mark}" fill-rule="evenodd" transform="translate(${tx.toFixed(3)} ${ty.toFixed(3)}) scale(${s.toFixed(5)})" d="${pathD}"/>
</svg>
`;
}

async function png(svg, size, out) {
  await sharp(Buffer.from(svg), { density: 300 }).resize(size, size).png().toFile(join(ROOT, out));
  console.log(`✓ ${out} (${size}²)`);
}

const tileTerracotta = compose({ tile: TERRACOTTA, mark: CREAM, scale: 0.7 });
const tileCream = compose({ tile: CREAM, mark: TERRACOTTA, scale: 0.7 });
const markTerracotta = compose({ mark: TERRACOTTA, scale: 0.92 });

const OG_CHILD = process.env.KLOPINO_OG_CHILD === '1';

// --- web (venue/admin panel) -------------------------------------------------
if (!OG_CHILD) {
  writeFileSync(join(ROOT, 'apps/web/public/favicon.svg'), tileTerracotta);
  console.log('✓ apps/web/public/favicon.svg');
  await png(markTerracotta, 256, 'apps/web/src/assets/klopino-mark.png');
  await png(markTerracotta, 256, 'apps/web/public/email/klopino-znak.png');
  await png(
    compose({ mark: CREAM, scale: 0.92 }),
    256,
    'apps/web/public/email/klopino-znak-krem.png',
  );

  // --- website -----------------------------------------------------------------
  await png(tileTerracotta, 256, 'apps/website/public/favicon.png');
  await png(tileCream, 256, 'apps/website/app/images/klopino-znak-krem.png');
  await png(markTerracotta, 256, 'apps/website/app/images/klopino-znak-transparent.png');

  // --- mobile (Expo) -----------------------------------------------------------
  await png(tileCream, 256, 'apps/mobile/assets/images/klopino-znak-krem.png');
  await png(markTerracotta, 256, 'apps/mobile/assets/images/klopino-znak-transparent.png');
  // App icon: iOS applies its own corner mask, so the tile is square (radius 0).
  await png(
    compose({ tile: TERRACOTTA, mark: CREAM, scale: 0.7, radius: 0 }),
    1024,
    'apps/mobile/assets/images/icon.png',
  );
  // Android adaptive: the safe zone is the central 66% of the 108 dp canvas.
  await png(
    compose({ mark: CREAM, scale: 0.5 }),
    1024,
    'apps/mobile/assets/images/android-icon-foreground.png',
  );
  await png(
    compose({ tile: TERRACOTTA, mark: TERRACOTTA, scale: 0.5, radius: 0 }),
    1024,
    'apps/mobile/assets/images/android-icon-background.png',
  );
  await png(
    compose({ mark: '#000000', scale: 0.5 }),
    1024,
    'apps/mobile/assets/images/android-icon-monochrome.png',
  );
  await png(markTerracotta, 512, 'apps/mobile/assets/images/splash-icon.png');
  await png(tileTerracotta, 48, 'apps/mobile/assets/images/favicon.png');
}

// --- website OG image ----------------------------------------------------------
// librsvg resolves fonts through fontconfig, which ignores woff2 — so the TTFs
// shipped by @expo-google-fonts/bitter (a mobile dependency) are exposed via a
// throwaway fonts.conf. FONTCONFIG_FILE must be set before sharp first loads a
// font, which is why this runs in a fresh process below.
const OG_W = 1200;
const OG_H = 630;
const INK = '#2A211A';
const BITTER_DIR = join(ROOT, 'node_modules', '@expo-google-fonts', 'bitter');
if (OG_CHILD) {
  const [vx, vy, , vh] = viewBox;
  const markH = 150;
  const s = markH / vh;
  const og = `<svg xmlns="http://www.w3.org/2000/svg" width="${OG_W}" height="${OG_H}" viewBox="0 0 ${OG_W} ${OG_H}">
  <rect width="${OG_W}" height="${OG_H}" fill="${CREAM}"/>
  <path fill="${TERRACOTTA}" fill-rule="evenodd" transform="translate(${110 - vx * s} ${215 - vy * s}) scale(${s})" d="${pathD}"/>
  <text x="300" y="330" font-family="Bitter" font-weight="700" font-size="118" fill="${TERRACOTTA}">Klopino</text>
  <text x="110" y="470" font-family="Bitter" font-weight="400" font-size="46" fill="${INK}">Dobra hrana ne završava u kanti.</text>
  <path fill="#F2CDAF" d="M0 560 C 250 510, 450 620, 700 580 S 1050 530, 1200 575 L1200 630 L0 630 Z"/>
</svg>`;
  await sharp(Buffer.from(og)).png().toFile(join(ROOT, 'apps/website/public/og-image.png'));
  console.log(`✓ apps/website/public/og-image.png (${OG_W}×${OG_H})`);
} else {
  const { execFileSync } = await import('node:child_process');
  const dir = mkdtempSync(join(tmpdir(), 'brand-fonts-'));
  writeFileSync(
    join(dir, 'fonts.conf'),
    `<?xml version="1.0"?><!DOCTYPE fontconfig SYSTEM "fonts.dtd"><fontconfig><dir>${BITTER_DIR}</dir><cachedir>${dir}</cachedir></fontconfig>`,
  );
  try {
    execFileSync(process.execPath, [fileURLToPath(import.meta.url)], {
      stdio: 'inherit',
      env: { ...process.env, KLOPINO_OG_CHILD: '1', FONTCONFIG_FILE: join(dir, 'fonts.conf') },
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
