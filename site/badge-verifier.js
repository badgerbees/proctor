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
const resultTitle = document.querySelector("#badge-result-title");
const manualStatus = document.querySelector("#manual-verification-status");
const manualIcon = manualStatus.querySelector(".verification-result-icon");
const manualTitle = manualStatus.querySelector(".verification-result-title");
const manualDetail = manualStatus.querySelector(".verification-result-detail");
const details = document.querySelector("#badge-details");
const tamperButton = document.querySelector("#tamper-skill");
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
  verdict.dataset.reason = reason;
  const labels = { valid: "VALID", signature_valid: "Signature verified", ready: "Ready" };
  verdict.dataset.state = reason === "valid" ? "pass" : labels[reason] ? "" : "fail";
  verdict.textContent = labels[reason] ?? "INVALID";
  status.textContent = message;
  const { tone, icon, title } = manualResults[reason];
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
  tamperButton.disabled = !bytes;
  tamperButton.hidden = !bytes;
  tamperButton.textContent = "Simulate 1-byte skill edit";
}

export async function showDemoBadge(attestation, source) {
  resultTitle.textContent = "See what happens when a signed skill changes";
  resultPanel.hidden = false;
  attestationInput.value = JSON.stringify(attestation, null, 2);
  badgeFile.value = "";
  fileInput.value = "";
  const bytes = new TextEncoder().encode(source);
  setOriginalSkill(bytes);
  if (await setSkillHash(bytes)) await verifyCurrent();
}

form.addEventListener("submit", (event) => {
  event.preventDefault();
  resultTitle.textContent = "Badge verification";
  resultPanel.hidden = false;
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
    resultTitle.textContent = "Badge verification";
    resultPanel.hidden = false;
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
  if (!originalSkill) return;
  edited = !edited;
  tamperButton.textContent = edited ? "Restore original skill" : "Simulate 1-byte skill edit";
  // Keep the source intact and add exactly one byte.
  const bytes = edited ? new Uint8Array(originalSkill.length + 1) : originalSkill;
  if (edited) {
    bytes.set(originalSkill);
    bytes[bytes.length - 1] = 0x20;
  }
  if (await setSkillHash(bytes)) {
    await verifyCurrent(edited ? "Added one trailing space to the skill. " : "Restored the original skill. ");
  }
});

keyDetails.addEventListener("toggle", () => {
  if (keyDetails.open) loadKey().catch(() => { keyJson.textContent = "Could not load the grader's public key."; });
});
