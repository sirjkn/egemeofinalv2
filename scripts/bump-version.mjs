// Adds one to the app version in src/version.ts (e.g. 2.18 → 2.19).
// After .99 it rolls over to the next major version (2.99 → 3.0).
import fs from "node:fs";

const file = new URL("../src/version.ts", import.meta.url);
const src = fs.readFileSync(file, "utf8");
const m = src.match(/APP_VERSION = "(\d+)\.(\d+)"/);
if (!m) { console.error("bump-version: APP_VERSION not found"); process.exit(1); }
let major = Number(m[1]);
let minor = Number(m[2]) + 1;
if (minor > 99) { major += 1; minor = 0; }
const next = `${major}.${minor}`;
fs.writeFileSync(file, src.replace(m[0], `APP_VERSION = "${next}"`));
console.log(`App version: v${m[1]}.${m[2]} → v${next}`);
