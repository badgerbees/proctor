import { cp, writeFile } from "node:fs/promises";
import { basename } from "node:path";

const grader = URL.parse(process.env.PROCTOR_GRADER_URL ?? "");
if (!grader || grader.protocol !== "https:" || grader.username || grader.password || grader.search || grader.hash) {
  throw new Error("Set PROCTOR_GRADER_URL to the deployed grader's HTTPS URL, without credentials, query, or fragment.");
}
if (!grader.pathname.endsWith("/")) grader.pathname += "/";

const source = new URL("../site/", import.meta.url);
const output = new URL("../dist/", import.meta.url);
await cp(source, output, {
  recursive: true,
  filter(path) {
    const name = basename(path);
    return !name.startsWith(".") || name === ".well-known";
  },
});
await writeFile(new URL("grader-config.js", output), `export const hostedGraderUrl = ${JSON.stringify(grader.href)};\n`);
