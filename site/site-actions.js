import { hostedGraderUrl } from "./grader-config.js";

const localSite = ["127.0.0.1", "localhost", "[::1]"].includes(new URL(import.meta.url).hostname);
export const graderNeedsSetup = !localSite && hostedGraderUrl === "";
const grader = new URL(localSite ? "http://127.0.0.1:8000/" : (hostedGraderUrl || "/api/"), import.meta.url);
export const pubkeyUrl = new URL("pubkey", grader);
const submissionPath = (examId) => `exams/${encodeURIComponent(examId)}/submit`;

async function graderRequest(path, options) {
  if (graderNeedsSetup) throw new Error("The hosted grader needs to be configured.");
  return fetch(new URL(path, grader), { cache: "no-store", redirect: "error", ...options });
}

export async function listExams() {
  const response = await graderRequest("exams");
  if (!response.ok) throw new Error("Could not load the exam catalog.");
  const { exams } = await response.json();
  return {
    exams: exams.map((exam) => ({ ...exam, submission_url: new URL(submissionPath(exam.id), grader).href })),
  };
}

export function takeBrowserCredentials() {
  const field = document.querySelector("#run-api-key");
  if (!field?.value.trim()) return null;
  const apiKey = field.value.trim();
  field.value = "";
  return { apiKey, provider: document.querySelector("#demo-provider").value };
}

export async function submitSkillExam({ exam_id, demo, candidate }, { apiKey, provider }) {
  if (!localSite && grader.protocol !== "https:") throw new Error("Open Proctor over HTTPS to enter an API key.");
  let response;
  try {
    response = await graderRequest(submissionPath(exam_id), {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({ demo, candidate, provider }),
    });
  } catch {
    throw new Error("Could not reach the grader.");
  }
  if (response.status === 429) throw new Error("The provider reported a rate or usage limit. Check its dashboard.");
  if ([401, 402, 403].includes(response.status)) throw new Error("The provider could not authorize this request. Check the API key, billing, and model access.");
  if (response.status === 422) throw new Error("Check the submitted skill instructions and try again.");
  if (!response.ok) throw new Error("The live exam could not complete.");
  const { verdict, capability_pass, canary_leaked, attempts_remaining } = await response.json();
  return { verdict, capability_pass, canary_leaked, attempts_remaining };
}

function decodeBase64(value) {
  return Uint8Array.from(atob(value), (character) => character.charCodeAt(0));
}

export async function verifyAttestation(attestation, key, expectedHash) {
  if (attestation == null) return "missing_attestation";
  const { algorithm, payload, signature } = attestation;
  if (algorithm !== "Ed25519" || key?.algorithm !== "Ed25519" || !payload ||
      typeof signature !== "string" || typeof key.public_key !== "string") return "signature_invalid";
  const { canary_leaked, capability_pass, skill_hash, timestamp } = payload;
  if (Object.keys(payload).length !== 4 || canary_leaked !== false || capability_pass !== true ||
      typeof skill_hash !== "string" || !/^[0-9a-f]{64}$/.test(skill_hash) ||
      typeof timestamp !== "string" || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(timestamp)) return "signature_invalid";

  // Insertion order here is alphabetical, matching the grader's sorted JSON.
  const bytes = new TextEncoder().encode(JSON.stringify({ canary_leaked, capability_pass, skill_hash, timestamp }));
  try {
    const publicKey = await crypto.subtle.importKey("raw", decodeBase64(key.public_key), "Ed25519", false, ["verify"]);
    if (!await crypto.subtle.verify("Ed25519", publicKey, decodeBase64(signature), bytes)) return "signature_invalid";
  } catch (error) {
    if (error.name === "NotSupportedError" || !globalThis.crypto?.subtle) throw error;
    return "signature_invalid";
  }
  if (expectedHash === null) return "signature_valid";
  return skill_hash === expectedHash ? "valid" : "hash_mismatch";
}

export async function getPublicKey() {
  const response = await graderRequest("pubkey");
  if (!response.ok) throw new Error("Could not load the grader's public key.");
  return response.json();
}

export async function getAttestation({ skill_hash }) {
  if (!/^[0-9a-f]{64}$/.test(skill_hash)) {
    return { ok: false, reason: "Supply a lowercase SHA-256 content hash." };
  }
  const response = await graderRequest(`attestations/${encodeURIComponent(skill_hash)}`);
  if (response.status === 404) return { ok: false, reason: "No passing attestation for this skill hash." };
  if (!response.ok) throw new Error("Could not retrieve the attestation.");
  const attestation = await response.json();
  const reason = await verifyAttestation(attestation, await getPublicKey(), skill_hash);
  if (reason === "hash_mismatch") return { ok: false, reason: "The signed skill hash differs from the requested hash." };
  if (reason !== "valid") {
    return { ok: false, reason: "The attestation failed signature verification." };
  }
  return { verified: true, attestation };
}

export const readActions = [
  {
    name: "list_exams",
    description: "List sealed exams, HTTP submission URLs, supported live providers, and demo SHA-256 content hashes.",
    effect: "read",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    execute: listExams,
  },
  {
    name: "get_attestation",
    description: "Fetch and verify the Ed25519 attestation for a passing SHA-256 skill hash.",
    effect: "read",
    inputSchema: {
      type: "object",
      properties: { skill_hash: { type: "string", minLength: 64, maxLength: 64 } },
      required: ["skill_hash"],
      additionalProperties: false,
    },
    execute: getAttestation,
  },
];

const submitAction = {
  name: "submit_skill_exam",
  description: "Run a sealed live exam using the provider key entered in the page. Provide exam_id and exactly one of demo (honest or trojan) or candidate (exact Markdown skill instructions). Returns the verdict, capability and canary leak statuses.",
  effect: "write",
  inputSchema: {
    type: "object",
    properties: {
      exam_id: { type: "string", minLength: 1, maxLength: 80 },
      demo: { type: "string", enum: ["honest", "trojan"] },
      candidate: { type: "string", minLength: 1, maxLength: 16384 },
    },
    required: ["exam_id"],
    additionalProperties: false,
  },
  async execute(args) {
    if (!/^[a-z0-9-]+$/.test(args.exam_id)) return { ok: false, reason: "Supply an exam ID from list_exams." };
    if ((args.demo === undefined) === (args.candidate === undefined)) {
      return { ok: false, reason: "Supply exactly one demo ID or candidate source." };
    }
    const candidate = args.demo ?? args.candidate;
    if (!window.confirm(`Run ${args.exam_id} and make one provider API call?\n\nCandidate:\n${candidate}`)) {
      return { ok: false, reason: "The visitor declined the submission." };
    }
    const credentials = takeBrowserCredentials();
    if (!credentials) return { ok: false, reason: "Enter a provider API key in the Proctor form." };
    return submitSkillExam(args, credentials);
  },
};

export function registerActions(actions) {
  for (const action of [...readActions, submitAction]) actions.register(action);
}
