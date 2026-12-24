// Tests Firestore security rules against the local emulator.
// Run with: npm run test:rules
import { after, before, beforeEach, describe, test } from "node:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import { deleteDoc, doc, getDoc, serverTimestamp, setDoc, updateDoc } from "firebase/firestore";

let env: RulesTestEnvironment;

before(async () => {
  env = await initializeTestEnvironment({
    projectId: "demo-tobacco",
    firestore: { rules: readFileSync(resolve("../firebase/firestore.rules"), "utf8"), host: "127.0.0.1", port: 8080 },
  });
});
after(async () => env.cleanup());

beforeEach(async () => {
  await env.clearFirestore();
  // Seed data as if the Python import script (Admin SDK) had written it.
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, "users/alice/experiments/exp1"), { name: "FedAvg baseline" });
    await setDoc(doc(db, "users/alice/experiments/exp1/rounds/r1"), { round: 1 });
    await setDoc(doc(db, "users/alice/predictions/p1"), { label: "healthy", confidence: 0.9 });
  });
});

const alice = () => env.authenticatedContext("alice").firestore();
const bob = () => env.authenticatedContext("bob").firestore();
const anon = () => env.unauthenticatedContext().firestore();

const goodPrediction = () => ({ label: "wildfire", confidence: 0.8, createdAt: serverTimestamp() });

describe("experiments (read-only for owner)", () => {
  test("owner can read own experiment and its rounds", async () => {
    await assertSucceeds(getDoc(doc(alice(), "users/alice/experiments/exp1")));
    await assertSucceeds(getDoc(doc(alice(), "users/alice/experiments/exp1/rounds/r1")));
  });
  test("another user cannot read it", async () => {
    await assertFails(getDoc(doc(bob(), "users/alice/experiments/exp1")));
    await assertFails(getDoc(doc(bob(), "users/alice/experiments/exp1/rounds/r1")));
  });
  test("signed-out visitor cannot read it", async () => {
    await assertFails(getDoc(doc(anon(), "users/alice/experiments/exp1")));
  });
  test("owner cannot create, edit or delete experiments or rounds", async () => {
    await assertFails(setDoc(doc(alice(), "users/alice/experiments/new"), { name: "x" }));
    await assertFails(updateDoc(doc(alice(), "users/alice/experiments/exp1"), { name: "hacked" }));
    await assertFails(deleteDoc(doc(alice(), "users/alice/experiments/exp1")));
    await assertFails(setDoc(doc(alice(), "users/alice/experiments/exp1/rounds/r2"), { round: 2 }));
  });
});

describe("predictions", () => {
  test("owner can create a valid prediction record", async () => {
    await assertSucceeds(setDoc(doc(alice(), "users/alice/predictions/p2"), goodPrediction()));
  });
  test("owner can create with an optional correct flag", async () => {
    await assertSucceeds(setDoc(doc(alice(), "users/alice/predictions/p4"), { ...goodPrediction(), correct: false }));
  });
  test("cannot create under another user's path", async () => {
    await assertFails(setDoc(doc(bob(), "users/alice/predictions/p2"), goodPrediction()));
  });
  test("signed-out visitor cannot create", async () => {
    await assertFails(setDoc(doc(anon(), "users/alice/predictions/p2"), goodPrediction()));
  });
  test("rejects extra fields, bad confidence, wrong types and client-chosen timestamps", async () => {
    const p = doc(alice(), "users/alice/predictions/p3");
    await assertFails(setDoc(p, { ...goodPrediction(), imageData: "AAAA" }));
    await assertFails(setDoc(p, { ...goodPrediction(), confidence: 1.5 }));
    await assertFails(setDoc(p, { ...goodPrediction(), confidence: "high" }));
    await assertFails(setDoc(p, { ...goodPrediction(), label: "" }));
    await assertFails(setDoc(p, { ...goodPrediction(), correct: "yes" }));
    await assertFails(setDoc(p, { ...goodPrediction(), createdAt: new Date("2020-01-01") }));
  });
  test("owner may toggle `correct` only; other fields stay immutable", async () => {
    await assertSucceeds(getDoc(doc(alice(), "users/alice/predictions/p1")));
    await assertFails(getDoc(doc(bob(), "users/alice/predictions/p1")));
    await assertSucceeds(updateDoc(doc(alice(), "users/alice/predictions/p1"), { correct: true }));
    await assertFails(updateDoc(doc(alice(), "users/alice/predictions/p1"), { correct: "yes" }));
    await assertFails(updateDoc(doc(alice(), "users/alice/predictions/p1"), { label: "other" }));
    await assertFails(updateDoc(doc(bob(), "users/alice/predictions/p1"), { correct: true }));
    await assertFails(deleteDoc(doc(bob(), "users/alice/predictions/p1")));
    await assertSucceeds(deleteDoc(doc(alice(), "users/alice/predictions/p1")));
  });
});

const goodSubmission = () => ({ label: "brown_spot", imageData: "data:image/jpeg;base64,abc", status: "pending", createdAt: serverTimestamp() });

describe("submissions", () => {
  test("owner can create a valid submission, with or without features", async () => {
    await assertSucceeds(setDoc(doc(alice(), "users/alice/submissions/s1"), goodSubmission()));
    await assertSucceeds(setDoc(doc(alice(), "users/alice/submissions/s2"), { ...goodSubmission(), features: "brown spots" }));
  });
  test("cannot create under another user's path or while signed out", async () => {
    await assertFails(setDoc(doc(bob(), "users/alice/submissions/s3"), goodSubmission()));
    await assertFails(setDoc(doc(anon(), "users/alice/submissions/s3"), goodSubmission()));
  });
  test("rejects bad status, extra fields and oversized images", async () => {
    const s = doc(alice(), "users/alice/submissions/s4");
    await assertFails(setDoc(s, { ...goodSubmission(), status: "approved" })); // must start pending
    await assertFails(setDoc(s, { ...goodSubmission(), extra: 1 }));
    await assertFails(setDoc(s, { ...goodSubmission(), label: "" }));
    await assertFails(setDoc(s, { ...goodSubmission(), imageData: "x".repeat(900001) }));
  });
  test("owner can delete own; nobody can update (status is set offline)", async () => {
    await setDoc(doc(alice(), "users/alice/submissions/s5"), goodSubmission());
    await assertFails(updateDoc(doc(alice(), "users/alice/submissions/s5"), { status: "approved" }));
    await assertFails(deleteDoc(doc(bob(), "users/alice/submissions/s5")));
    await assertSucceeds(deleteDoc(doc(alice(), "users/alice/submissions/s5")));
  });
});

describe("contributions (shared tally)", () => {
  test("any signed-in user can read the board; owner can write own, others cannot", async () => {
    await assertSucceeds(setDoc(doc(alice(), "contributions/alice"), { email: "a@x.com", name: "Alice", added: 1 }));
    await assertSucceeds(getDoc(doc(bob(), "contributions/alice"))); // board is readable by any signed-in user
    await assertFails(getDoc(doc(anon(), "contributions/alice"))); // but not signed out
    await assertFails(setDoc(doc(bob(), "contributions/alice"), { name: "Hacked", added: 999 })); // not your doc
  });
  test("rejects extra fields and non-integer counts", async () => {
    await assertFails(setDoc(doc(alice(), "contributions/alice"), { name: "Alice", added: 1, extra: true }));
    await assertFails(setDoc(doc(alice(), "contributions/alice"), { name: "Alice", added: 1.5 }));
    await assertFails(setDoc(doc(alice(), "contributions/alice"), { name: "Alice", added: -1 }));
  });
});

describe("default deny", () => {
  test("unknown paths are blocked, even for signed-in users", async () => {
    await assertFails(setDoc(doc(alice(), "other/doc"), { a: 1 }));
    await assertFails(getDoc(doc(alice(), "users/alice")));
  });
});
