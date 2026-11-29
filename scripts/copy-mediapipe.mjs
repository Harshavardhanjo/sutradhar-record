// Copies the MediaPipe vision wasm + loader from node_modules into public/mediapipe/wasm (L12: self-hosted,
// so a blocked CDN doesn't remove framing tips). Runs before `dev` and `build`; the output is gitignored so
// the ~15 MB binaries stay out of git. The loader gets an eslint-disable header: eslint lints public/.
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const src = join(root, "node_modules/@mediapipe/tasks-vision/wasm");
const out = join(root, "public/mediapipe/wasm");
mkdirSync(out, { recursive: true });
copyFileSync(join(src, "vision_wasm_internal.wasm"), join(out, "vision_wasm_internal.wasm"));
const js = readFileSync(join(src, "vision_wasm_internal.js"), "utf8");
writeFileSync(join(out, "vision_wasm_internal.js"), `/* eslint-disable */\n${js}`);
console.log("mediapipe wasm copied to public/mediapipe/wasm");
