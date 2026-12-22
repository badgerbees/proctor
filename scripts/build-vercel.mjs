import { cp, writeFile } from "node:fs/promises";
import { basename } from "node:path";

const graderSetting = process.env.PROCTOR_GRADER_URL?.trim();
let hostedGraderUrl = "";
if (graderSetting) {
  const grader = URL.parse(graderSetting);
  if (!grader || grader.protocol !== "https:" || grader.username || grader.password || grader.search || grader.hash) {
    throw new Error("Set PROCTOR_GRADER_URL to the deployed grader's HTTPS URL, without credentials, query, or fragment.");
  }
  if (!grader.pathname.endsWith("/")) grader.pathname += "/";
  hostedGraderUrl = grader.href;
}

const source = new URL("../site/", import.meta.url);
const output = new URL("../dist/", import.meta.url);
await cp(source, output, {
  recursive: true,
  filter(path) {
    const name = basename(path);
    return !name.startsWith(".") || name === ".well-known";
  },
});
await writeFile(new URL("grader-config.js", output), `export const hostedGraderUrl = ${JSON.stringify(hostedGraderUrl)};\n`);
