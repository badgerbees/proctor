import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { registerActions, verifyAttestation } from "../site-actions.js";
import { registerActions as registerBridge } from "../bridge/bridge-actions.js";
import { ActionRegistry } from "../runtime/actions.js";

const scope = { base: "http://127.0.0.1:8080", network: "proctor" };
const manifest = JSON.parse(await readFile(new URL("../agent-manifest.json", import.meta.url), "utf8"));

test("the runtime accepts every action advertised in the manifest", () => {
  const registry = new ActionRegistry();
  registerActions({ register: (definition) => registry.register(scope, definition) });
  const catalog = registry.catalog(scope);
  assert.deepEqual(catalog.map(({ name }) => name).sort(), [...manifest.actions.agentTools].sort());
  assert.deepEqual(Object.fromEntries(catalog.map(({ name, effect }) => [name, effect])), {
    list_exams: "read",
    get_attestation: "read",
    submit_skill_exam: "write",
  });
});

test("the bridge registers only the public reads", () => {
  const registry = new ActionRegistry();
  registerBridge({ register: (definition) => registry.register(scope, definition) });
  const catalog = registry.catalog(scope);
  assert.deepEqual(catalog.map(({ name }) => name).sort(), ["get_attestation", "list_exams"]);
  assert.ok(catalog.every(({ effect, availability }) => effect === "read" && availability === "bridge"));
});

test("verification distinguishes a changed skill from a changed signature or missing badge", async () => {
  const { privateKey, publicKey } = await crypto.subtle.generateKey("Ed25519", true, ["sign", "verify"]);
  const payload = {
    canary_leaked: false,
    capability_pass: true,
    skill_hash: "a".repeat(64),
    timestamp: "2026-12-22T00:00:00Z",
  };
  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  const signature = Buffer.from(await crypto.subtle.sign("Ed25519", privateKey, bytes)).toString("base64");
  const key = { algorithm: "Ed25519", public_key: Buffer.from(await crypto.subtle.exportKey("raw", publicKey)).toString("base64") };
  const attestation = { algorithm: "Ed25519", payload, signature };
  const otherHash = "b".repeat(64);

  assert.equal(await verifyAttestation(attestation, key, payload.skill_hash), "valid");
  assert.equal(await verifyAttestation(attestation, key, null), "signature_valid");
  assert.equal(await verifyAttestation(attestation, key, otherHash), "hash_mismatch");
  const editedBadge = { ...attestation, payload: { ...payload, skill_hash: otherHash } };
  assert.equal(await verifyAttestation(editedBadge, key, otherHash), "signature_invalid");
  assert.equal(await verifyAttestation(editedBadge, key, null), "signature_invalid");
  assert.equal(await verifyAttestation(null, key, payload.skill_hash), "missing_attestation");
});
