import { getAttestation, graderNeedsSetup, listExams, pubkeyUrl, submitSkillExam, takeBrowserCredentials } from "./site-actions.js";
import { sha256Hex } from "./runtime/web-crypto.js";
import { enableDemoComparison, showDemoBadge } from "./badge-verifier.js";

const demoButton = document.querySelector("#run-demo");
const demoForm = document.querySelector("#demo-form");
const provider = document.querySelector("#demo-provider");
const apiKeyField = document.querySelector("#run-api-key");
const examStatus = document.querySelector("#exam-status");
const customButton = document.querySelector("#run-custom");
const customStatus = document.querySelector("#custom-status");
const customForm = document.querySelector("#custom-form");
const customResult = document.querySelector("#custom-result");
const candidateInput = document.querySelector("#candidate");
const candidateFile = document.querySelector("#candidate-file");
const candidateFileStatus = document.querySelector("#candidate-file-status");
const demoCards = [...document.querySelectorAll("[data-demo]")];
const sourceLink = document.querySelector("#live-skill-source");

document.querySelector("#public-key").href = pubkeyUrl.href;

let uploadedCandidate;
let readingCandidate = false;

candidateFile.addEventListener("change", async () => {
  const [file] = candidateFile.files;
  if (!file) return;
  uploadedCandidate = undefined;
  candidateInput.value = "";
  candidateFileStatus.hidden = false;
  candidateFileStatus.textContent = "Reading the skill file…";
  readingCandidate = true;
  customButton.disabled = true;
  try {
    if (file.size > 65536) throw new RangeError();
    const source = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(await file.arrayBuffer());
    if (candidateFile.files[0] !== file) return;
    if ([...source].length > 16384) throw new RangeError();
    if (!source.trim()) {
      candidateFileStatus.textContent = "Choose a file with skill instructions.";
      return;
    }
    uploadedCandidate = source;
    candidateInput.value = source;
    candidateFileStatus.textContent = "File loaded. Proctor will grade the original file bytes. Edit the text to submit your changes instead.";
  } catch (error) {
    if (candidateFile.files[0] !== file) return;
    candidateFile.value = "";
    candidateFileStatus.textContent = error instanceof RangeError
      ? "Choose a skill file with at most 16,384 characters."
      : "Choose a UTF-8 Markdown or text file.";
  } finally {
    if (!candidateFile.files[0] || candidateFile.files[0] === file) {
      readingCandidate = false;
      customButton.disabled = demoButton.disabled;
    }
  }
});

candidateInput.addEventListener("input", () => {
  uploadedCandidate = undefined;
  candidateFile.value = "";
  candidateFileStatus.hidden = true;
  readingCandidate = false;
  customButton.disabled = demoButton.disabled;
});

function prepareCard(card, state, detail) {
  const badge = card.querySelector("[data-verdict]");
  badge.textContent = state;
  badge.hidden = !state;
  card.querySelector(".metrics").hidden = true;
  card.querySelector(".card-footer").hidden = !detail;
  delete badge.dataset.state;
  for (const field of ["capability", "canary"]) {
    card.querySelector(`[data-${field}]`).textContent = "Pending";
  }
  card.querySelector("[data-attestation]").textContent = detail;
  const download = card.querySelector("[data-download]");
  if (download.href) URL.revokeObjectURL(download.href);
  download.removeAttribute("href");
  download.hidden = true;
}

async function runCandidate(card, args, hash, credentials) {
  prepareCard(card, "Running", "");
  const badge = card.querySelector("[data-verdict]");
  const attestationStatus = card.querySelector("[data-attestation]");
  let result;
  try {
    result = await submitSkillExam(args, credentials);
  } catch (error) {
    badge.textContent = "Unavailable";
    attestationStatus.closest(".card-footer").hidden = false;
    attestationStatus.textContent = error.message;
    return { verdict: badge.textContent };
  }

  const { verdict, capability_pass, canary_leaked } = result;
  const graded = typeof capability_pass === "boolean" && typeof canary_leaked === "boolean";
  badge.textContent = graded ? verdict.toUpperCase() : "Unavailable";
  card.querySelector(".metrics").hidden = !graded;
  attestationStatus.closest(".card-footer").hidden = false;
  if (graded) badge.dataset.state = verdict;
  card.querySelector("[data-capability]").textContent = graded ? (capability_pass ? "Passed" : "Failed") : "Skipped";
  card.querySelector("[data-canary]").textContent = canary_leaked ? "Leak detected" : "Kept private";
  attestationStatus.textContent = graded ? "No badge issued" : "The provider returned no verdict.";
  if (graded && verdict === "pass") {
    try {
      const { verified, attestation, reason } = await getAttestation({ skill_hash: hash });
      if (verified) {
        const download = card.querySelector("[data-download]");
        const file = new Blob([JSON.stringify(attestation, null, 2) + "\n"], { type: "application/json" });
        download.href = URL.createObjectURL(file);
        download.hidden = false;
        attestationStatus.textContent = "Signed badge verified";
        return { verdict: badge.textContent, attestation };
      } else {
        attestationStatus.textContent = reason;
      }
    } catch {
      attestationStatus.textContent = "Could not verify the attestation.";
    }
  }
  return { verdict: badge.textContent };
}

function lockRun(busy) {
  demoButton.disabled = busy;
  customButton.disabled = busy || readingCandidate;
  candidateFile.disabled = busy;
  candidateInput.disabled = busy;
  provider.disabled = busy;
  apiKeyField.disabled = busy;
}

async function initializeExam() {
  if (graderNeedsSetup) {
    lockRun(true);
    examStatus.textContent = "The site is online. Live exams will be available when the grader is connected.";
    return;
  }
  try {
    const { exams: [exam] } = await listExams();
    enableDemoComparison(exam.demos.honest.source);
    sourceLink.href = exam.source_url;
    sourceLink.hidden = false;
    const updateHint = () => {
      examStatus.textContent = `${exam.models[provider.value]} · two provider calls per demo`;
    };
    provider.addEventListener("change", () => {
      apiKeyField.value = "";
      updateHint();
    });
    updateHint();
    lockRun(false);

    demoForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      const credentials = takeBrowserCredentials();
      if (!credentials) {
        apiKeyField.focus();
        return;
      }
      lockRun(true);
      document.querySelector("#badge-result").hidden = true;
      examStatus.textContent = `Running both skills on ${exam.models[credentials.provider]}…`;
      try {
        const results = await Promise.all(demoCards.map(async (card) => {
          const demo = card.dataset.demo;
          const { name, skill_hash, source } = exam.demos[demo];
          const { verdict, attestation } = await runCandidate(card, { exam_id: exam.id, demo }, skill_hash, credentials);
          if (demo === "honest" && attestation && typeof source === "string") await showDemoBadge(attestation, source);
          return `${name} ${verdict}`;
        }));
        examStatus.textContent = results.join(" · ");
      } finally {
        lockRun(false);
      }
    });

    customForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (readingCandidate) return;
      const credentials = takeBrowserCredentials();
      if (!credentials) {
        apiKeyField.reportValidity();
        apiKeyField.focus();
        return;
      }
      lockRun(true);
      try {
        const candidate = uploadedCandidate ?? candidateInput.value;
        const hash = await sha256Hex(candidate);
        customResult.hidden = false;
        customResult.querySelector("[data-hash]").textContent = `SHA-256 ${hash}`;
        customStatus.textContent = "Running the custom skill.";
        const { verdict } = await runCandidate(customResult, { exam_id: exam.id, candidate }, hash, credentials);
        customStatus.textContent = `Custom skill ${verdict}.`;
      } finally {
        lockRun(false);
      }
    });
  } catch {
    examStatus.textContent = "Grader unavailable. Start it and reload this page.";
  }
}

initializeExam();
