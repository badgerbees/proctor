import { getPublicKey, pubkeyUrl, verifyAttestation } from "./site-actions.js";
import { sha256Hex } from "./runtime/web-crypto.js";

const form = document.querySelector("#badge-form");
const badgeFile = document.querySelector("#badge-file");
const attestationInput = document.querySelector("#attestation-json");
const hashInput = document.querySelector("#verify-hash");
const fileInput = document.querySelector("#verify-skill-file");
const verdict = document.querySelector("#verification-verdict");
const status = document.querySelector("#verification-status");
const resultPanel = document.querySelector("#badge-result");
const manualStatus = document.querySelector("#manual-verification-status");
const manualIcon = manualStatus.querySelector(".verification-result-icon");
const manualTitle = manualStatus.querySelector(".verification-result-title");
const manualDetail = manualStatus.querySelector(".verification-result-detail");
const details = document.querySelector("#badge-details");
const tamperButton = document.querySelector("#tamper-skill");
const compareDemoButton = document.querySelector("#compare-demo-skill");
const manualTamperButton = document.querySelector("#tamper-uploaded-skill");
const keyDetails = document.querySelector("#badge-public-key");
const keyJson = document.querySelector("#badge-key-json");
document.querySelector("#badge-pubkey-link").href = pubkeyUrl.href;
document.querySelector("#verify-link").addEventListener("click", () => { details.open = true; });

const messages = {
  valid: "The signature is valid and the badge matches this version of the skill.",
  signature_valid: "The signature is valid. Add the original skill file or its SHA-256 hash to check the version.",
  signature_invalid: "The attestation signature is invalid.",
  hash_mismatch: "Hash mismatch. The badge belongs to the original version of the skill.",
  missing_attestation: "Upload a badge JSON file or paste its contents.",
};
const manualResults = {
  valid: { tone: "valid", icon: "✓", title: "Valid receipt" },
  signature_valid: { tone: "partial", icon: "i", title: "Signature verified · version unchecked" },
  hash_mismatch: { tone: "invalid", icon: "×", title: "Invalid for this skill version" },
  signature_invalid: { tone: "invalid", icon: "×", title: "Invalid receipt" },
  missing_attestation: { tone: "neutral", icon: "i", title: "Badge needed" },
  ready: { tone: "neutral", icon: "i", title: "Verification status" },
};

let publicKeyRequest;
let originalSkill;
let edited = false;
let revision = 0;
let hashRevision = 0;
let demoSample;
let demoRevision = 0;

function loadKey() {
  publicKeyRequest ??= getPublicKey().then((key) => {
    keyJson.textContent = JSON.stringify(key, null, 2);
    return key;
  }).catch((error) => {
    publicKeyRequest = undefined;
    throw error;
  });
  return publicKeyRequest;
}

function renderResult(reason, message = messages[reason]) {
  const { tone, icon, title } = manualResults[reason];
  manualStatus.dataset.reason = reason;
  manualStatus.dataset.tone = tone;
  manualIcon.textContent = icon;
  manualTitle.textContent = title;
  manualDetail.textContent = message;
  manualStatus.hidden = false;
}

function reset(message = "Select Verify badge to check the current inputs.") {
  revision += 1;
  renderResult("ready", message);
}

async function verifyCurrent(editMessage = "") {
  const run = ++revision;
  const expectedHash = hashInput.value.trim().toLowerCase();
  let attestation;
  try {
    attestation = JSON.parse(attestationInput.value.trim() || "null");
  } catch {
    renderResult("signature_invalid", "The attestation JSON is malformed.");
    return;
  }
  if (attestation == null) {
    renderResult("missing_attestation");
    return;
  }
  if (expectedHash && !/^[0-9a-f]{64}$/.test(expectedHash)) {
    renderResult("ready", "Enter a 64-character SHA-256 hash or choose a skill file.");
    return;
  }

  renderResult("ready", expectedHash ? "Checking the signature and skill hash…" : "Checking the signature…");
  try {
    const reason = await verifyAttestation(attestation, await loadKey(), expectedHash || null);
    if (run === revision) renderResult(reason, `${editMessage}${messages[reason]}`);
  } catch {
    if (run === revision) renderResult("ready", "Could not verify the badge. Check the grader and browser's WebCrypto support.");
  }
}

async function setSkillHash(bytes) {
  hashInput.value = "";
  reset("Calculating the skill's SHA-256 hash…");
  const run = ++hashRevision;
  const hash = await sha256Hex(bytes);
  if (run !== hashRevision) return false;
  hashInput.value = hash;
  return true;
}

function setOriginalSkill(bytes) {
  hashRevision += 1;
  originalSkill = bytes;
  edited = false;
  manualTamperButton.disabled = !bytes;
  manualTamperButton.hidden = !bytes;
  manualTamperButton.textContent = "Simulate 1-byte skill edit";
}

function withTrailingSpace(bytes) {
  const editedBytes = new Uint8Array(bytes.length + 1);
  editedBytes.set(bytes);
  editedBytes[bytes.length] = 0x20;
  return editedBytes;
}

async function verifyDemoBadge() {
  const run = ++demoRevision;
  const { attestation, bytes, edited } = demoSample;
  verdict.dataset.reason = "ready";
  verdict.dataset.state = "";
  verdict.textContent = "Checking";
  status.textContent = "Checking the demo badge…";
  tamperButton.disabled = true;
  try {
    const hash = await sha256Hex(edited ? withTrailingSpace(bytes) : bytes);
    const reason = await verifyAttestation(attestation, await loadKey(), hash);
    if (run !== demoRevision) return;
    verdict.dataset.reason = reason;
    verdict.dataset.state = reason === "valid" ? "pass" : "fail";
    verdict.textContent = reason === "valid" ? "VALID" : "INVALID";
    status.textContent = messages[reason];
  } catch {
    if (run !== demoRevision) return;
    verdict.textContent = "Unavailable";
    status.textContent = "Could not verify the demo badge.";
  } finally {
    if (run === demoRevision) tamperButton.disabled = false;
  }
}

export async function showDemoBadge(attestation, source) {
  demoSample = { attestation, bytes: new TextEncoder().encode(source), edited: false };
  tamperButton.textContent = "Simulate 1-byte skill edit";
  resultPanel.hidden = false;
  await verifyDemoBadge();
}

export function enableDemoComparison(source) {
  if (typeof source !== "string" || !source) return;
  compareDemoButton.hidden = false;
  compareDemoButton.addEventListener("click", async () => {
    fileInput.value = "";
    const bytes = new TextEncoder().encode(source);
    setOriginalSkill(bytes);
    if (await setSkillHash(bytes)) {
      if (attestationInput.value.trim()) await verifyCurrent("Compared with the pinned demo skill. ");
      else reset("Pinned demo skill selected. Upload or paste a badge to compare it.");
    }
  });
}

form.addEventListener("submit", (event) => {
  event.preventDefault();
  verifyCurrent();
});

badgeFile.addEventListener("change", async () => {
  const [file] = badgeFile.files;
  if (!file) return;
  attestationInput.value = "";
  reset("Reading the badge file…");
  if (file.size > 65536) {
    reset("Choose a badge JSON file under 64 KB.");
    return;
  }
  try {
    const json = await file.text();
    if (badgeFile.files[0] !== file) return;
    attestationInput.value = json;
    await verifyCurrent();
  } catch {
    if (badgeFile.files[0] === file) reset("Could not read the badge file.");
  }
});

attestationInput.addEventListener("input", () => {
  badgeFile.value = "";
  reset();
});
hashInput.addEventListener("input", () => {
  fileInput.value = "";
  setOriginalSkill(undefined);
  reset();
});

fileInput.addEventListener("change", async () => {
  const [file] = fileInput.files;
  setOriginalSkill(undefined);
  hashInput.value = "";
  reset(file ? "Reading the skill file…" : "Enter a hash or choose a skill file.");
  if (!file) return;
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (fileInput.files[0] !== file) return;
    if (file.name.toLowerCase().endsWith(".json") && file.size <= 65536) {
      let json;
      try { json = JSON.parse(new TextDecoder().decode(bytes)); } catch { /* The skill may be plain text. */ }
      if (json?.algorithm === "Ed25519" && json.payload?.skill_hash && json.signature) {
        fileInput.value = "";
        reset("Use Upload badge for this JSON. Choose the original skill file here to compare versions.");
        return;
      }
    }
    setOriginalSkill(bytes);
    if (await setSkillHash(bytes)) {
      if (attestationInput.value.trim()) await verifyCurrent();
      else reset("Skill hash ready. Upload or paste a badge to compare it.");
    }
  } catch {
    if (fileInput.files[0] === file) reset("Could not read the skill file.");
  }
});

tamperButton.addEventListener("click", async () => {
  if (!demoSample) return;
  demoSample.edited = !demoSample.edited;
  tamperButton.textContent = demoSample.edited ? "Restore original skill" : "Simulate 1-byte skill edit";
  await verifyDemoBadge();
});

manualTamperButton.addEventListener("click", async () => {
  if (!originalSkill) return;
  edited = !edited;
  manualTamperButton.textContent = edited ? "Restore original skill" : "Simulate 1-byte skill edit";
  const bytes = edited ? withTrailingSpace(originalSkill) : originalSkill;
  if (await setSkillHash(bytes)) {
    await verifyCurrent(edited ? "Added one trailing space to the skill. " : "Restored the original skill. ");
  }
});

keyDetails.addEventListener("toggle", () => {
  if (keyDetails.open) loadKey().catch(() => { keyJson.textContent = "Could not load the grader's public key."; });
});
