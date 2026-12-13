// Re-encodes the placeholder JPEG photos in app/images/ in place: resize to
// max 1600px on the longest edge (never upscale) and re-encode with mozjpeg
// quality 78. The two PNG logos are left untouched. Run with:
//   pnpm optimize:images
//
// These photos are stock placeholders (real venue photography lands later),
// so overwriting them in place and committing the result is intentional.
import { readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const MAX_EDGE = 1600;
const JPEG_QUALITY = 78;

const imagesDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'app', 'images');

function formatSize(bytes) {
  return `${(bytes / 1024).toFixed(1)} KB`;
}

async function optimizeJpeg(filePath) {
  const before = (await stat(filePath)).size;
  const input = await readFile(filePath);

  const image = sharp(input);
  const metadata = await image.metadata();
  const longestEdge = Math.max(metadata.width ?? 0, metadata.height ?? 0);

  let pipeline = image;
  if (longestEdge > MAX_EDGE) {
    // `fit: inside` + only one of width/height keeps aspect ratio while
    // capping whichever dimension is the longest edge.
    pipeline = pipeline.resize({
      width: MAX_EDGE,
      height: MAX_EDGE,
      fit: 'inside',
      withoutEnlargement: true,
    });
  }

  const output = await pipeline.jpeg({ quality: JPEG_QUALITY, mozjpeg: true }).toBuffer();
  await writeFile(filePath, output);

  const after = output.length;
  console.log(
    `${filePath.split('/').pop()}: ${formatSize(before)} -> ${formatSize(after)} ` +
      `(${(100 - (after / before) * 100).toFixed(0)}% smaller)`,
  );
}

async function main() {
  const entries = await readdir(imagesDir);
  const jpegs = entries.filter((name) => ['.jpg', '.jpeg'].includes(extname(name).toLowerCase()));

  if (jpegs.length === 0) {
    console.log('No jpg files found in app/images/.');
    return;
  }

  for (const name of jpegs) {
    await optimizeJpeg(join(imagesDir, name));
  }
}

main().catch((error) => {
  console.error('optimize-images failed:', error);
  process.exitCode = 1;
});
