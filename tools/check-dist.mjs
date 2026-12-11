import { createHash } from "node:crypto";
import sharp from "sharp";
import { access, readFile, readdir, stat } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { createCalendar, readCalendarContent } from "./generate-calendar.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const output = join(root, "dist");
const html = await readFile(join(output, "index.html"), "utf8");
const files = await readdir(output);
const calendar = await readFile(join(output, "wedding.ics"), "utf8");
const stamp = calendar.match(/^DTSTAMP:(\d{8}T\d{6}Z)\r?$/m)?.[1];
if (!stamp || calendar !== createCalendar(await readCalendarContent(), stamp) ||
    calendar !== await readFile(join(root, "wedding.ics"), "utf8") ||
    !html.includes('href="wedding.ics"')) {
  throw new Error("일정 파일 또는 HTML 링크가 현재 예식 정보와 일치하지 않습니다.");
}
const assets = ["styles", "play-pause", "opening-images", "gallery-images", "content", "shuttle-notice", "script"];
for (const name of assets) {
  const matching = files.filter((file) => file.startsWith(`${name}.`) && /\.[a-f0-9]{10}\.(?:css|js)$/.test(file));
  if (matching.length !== 1) throw new Error(`${name}의 해시 파일 수가 1개가 아닙니다.`);
  const file = matching[0];
  const bytes = await readFile(join(output, file));
  const hash = createHash("sha256").update(bytes).digest("hex").slice(0, 10);
  if (!file.includes(`.${hash}.`) || !html.includes(`"${file}"`)) {
    throw new Error(`${name} 파일명 또는 HTML 참조가 일치하지 않습니다.`);
  }
}

const manifestName = files.find((file) => /^opening-images\.[a-f0-9]{10}\.js$/.test(file));
const sandbox = { window: {} };
runInNewContext(await readFile(join(output, manifestName), "utf8"), sandbox);
const photos = sandbox.window.OPENING_IMAGES;
if (!Array.isArray(photos) || !photos.length) throw new Error("오프닝 사진 목록이 비었습니다.");
for (const photo of photos) {
  if (!/^data:image\/webp;base64,[A-Za-z0-9+/]+=*$/.test(photo.blur)) {
    throw new Error("흐린 배경 이미지가 인라인 WebP가 아닙니다.");
  }
  const paths = [photo.src,
    ...photo.srcset.split(", ").map((candidate) => candidate.split(" ")[0]),
    ...photo.mobileSrcset.split(", ").map((candidate) => candidate.split(" ")[0])];
  for (const path of paths) await access(join(output, path));
}
if ((await readdir(join(output, "assets", "opening"))).some((name) => /^DSC\d+\.jpg$/i.test(name))) {
  throw new Error("원본 JPG가 배포 폴더에 포함됐습니다.");
}
const galleryManifest = files.find((file) => /^gallery-images\.[a-f0-9]{10}\.js$/.test(file));
const gallerySandbox = { window: {} };
runInNewContext(await readFile(join(output, galleryManifest), "utf8"), gallerySandbox);
const galleryPhotos = gallerySandbox.window.GALLERY_IMAGES;
const contentManifest = files.find((file) => /^content\.[a-f0-9]{10}\.js$/.test(file));
runInNewContext(await readFile(join(output, contentManifest), "utf8"), gallerySandbox);
const openingPhoto = gallerySandbox.window.WEDDING_CONTENT.openingPhotos?.[0];
if (!openingPhoto?.src || !html.includes(`href="${openingPhoto.src}"`) ||
    !html.includes(`imagesrcset="${openingPhoto.srcset}"`)) {
  throw new Error("대표 사진 preload가 content.js의 사진과 다릅니다.");
}
await access(join(output, openingPhoto.src));
const sourceGalleryCount = (await readdir(join(root, "assets", "gallery"))).filter((name) => /\.jpe?g$/i.test(name)).length;
if (!Array.isArray(galleryPhotos) || !galleryPhotos.length ||
    (sourceGalleryCount > 0 && galleryPhotos.length !== sourceGalleryCount) ||
    new Set(galleryPhotos.map((photo) => photo.src)).size !== galleryPhotos.length) {
  throw new Error("갤러리 사진 목록과 원본 사진 수가 다릅니다.");
}
for (const photo of galleryPhotos) {
  if (!photo.thumbnail || !photo.mobileSrc || !photo.mobileSrcset) {
    throw new Error("갤러리 썸네일 또는 모바일 이미지가 없습니다.");
  }
  for (const candidate of photo.srcset.split(", ")) {
    const [path, descriptor] = candidate.split(" ");
    const bytes = await readFile(join(output, path));
    const metadata = await sharp(bytes).metadata();
    if (!metadata.width || metadata.width > Number.parseInt(descriptor, 10) ||
        Math.abs(metadata.width / metadata.height - photo.width / photo.height) > .01) {
      throw new Error(`갤러리 이미지 크기 또는 비율이 맞지 않습니다: ${path}`);
    }
    if (path === photo.thumbnail || path === photo.mobileSrc) {
      const hash = createHash("sha256").update(bytes).digest("hex").slice(0, 10);
      if (!path.endsWith(`-${hash}.webp`)) throw new Error(`최적화 이미지 해시가 다릅니다: ${path}`);
    }
  }
  for (const candidate of photo.mobileSrcset.split(", ")) {
    if (!photo.srcset.split(", ").includes(candidate) || Number.parseInt(candidate.split(" ")[1], 10) > 960) {
      throw new Error("모바일 후보에 없는 이미지 또는 960px보다 큰 이미지가 포함됐습니다.");
    }
  }
  if (!photo.srcset.includes(`${photo.thumbnail} 320w`) ||
      !photo.mobileSrcset.includes(`${photo.mobileSrc} 960w`)) {
    throw new Error("썸네일·모바일 이미지가 표시 후보와 다릅니다.");
  }
}
if (openingPhoto.mobileSrcset && (!html.includes(`imagesrcset="${openingPhoto.mobileSrcset}"`) ||
    !html.includes(`href="${openingPhoto.mobileSrc}"`))) {
  throw new Error("대표 사진 모바일 preload가 화면 표시 후보와 다릅니다.");
}
if (!sourceGalleryCount) console.log("Local JPG originals absent; validated manifest assets, dimensions and optimized image hashes.");
if ((await readdir(join(output, "assets", "gallery"))).some((name) => /\.jpe?g$/i.test(name))) {
  throw new Error("갤러리 원본 JPG가 배포 폴더에 포함됐습니다.");
}
await access(join(output, "assets", "share", "kakao-thumbnail.jpg"));
for (const name of ["shuttle-map.webp", "shuttle-guide.webp"]) {
  await access(join(output, "assets", "location", name));
}
const mobileBytes = (await Promise.all(photos.map(async (photo) => {
  const candidate = photo.mobileSrcset.split(", ").at(-1).split(" ")[0];
  return (await stat(join(output, candidate))).size;
}))).reduce((sum, size) => sum + size, 0);
console.log(`Checked ${photos.length} opening and ${galleryPhotos.length} gallery photos and hashed assets; 1024px opening total: ${mobileBytes} bytes.`);
