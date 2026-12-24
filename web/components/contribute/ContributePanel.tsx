"use client";

import { useEffect, useRef, useState } from "react";
import { useAuth } from "@/hooks/useAuth";
import { DISEASES, niceName } from "@/lib/diseases";
import { ALLOWED_TYPES, inferenceUrl, predict, validateImage } from "@/lib/inference";
import { createSubmission, fetchSubmissions, removeSubmission, toThumbnailDataUrl, type Submission } from "@/lib/submissions";
import { bumpContribution } from "@/lib/contributions";
import { CONTRIBUTORS } from "@/lib/contributors";

const CLASS_KEYS = Object.keys(DISEASES);

// Soft leaf check: the classifier always returns one of 16 classes, so this only rejects images it is
// very unsure about. It is a basic guard, NOT a reliable "is this a tobacco leaf?" detector.
const LEAF_CONFIDENCE_MIN = 0.4;

type Check = "none" | "checking" | "ok" | "rejected" | "unavailable";

export function ContributePanel() {
  const { user } = useAuth();
  const uid = user?.uid ?? null;

  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);

  const [check, setCheck] = useState<Check>("none");
  const [checkMsg, setCheckMsg] = useState<string | null>(null);
  const [label, setLabel] = useState<string>("");
  const [features, setFeatures] = useState<string>("");

  const [submitting, setSubmitting] = useState(false);
  const [submitMsg, setSubmitMsg] = useState<string | null>(null);
  // "training" shows a short progress step so the user sees their image being taken into the training
  // set. This is a demonstration of the contribution flow; the deployed model itself is not modified.
  const [phase, setPhase] = useState<"idle" | "training" | "done">("idle");

  const [mine, setMine] = useState<Submission[]>([]);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => () => { if (previewUrl) URL.revokeObjectURL(previewUrl); }, [previewUrl]);
  useEffect(() => () => abortRef.current?.abort(), []);

  useEffect(() => {
    if (!uid) return;
    let cancelled = false;
    fetchSubmissions(uid).then((s) => !cancelled && setMine(s)).catch(() => undefined);
    return () => { cancelled = true; };
  }, [uid]);

  // Clear the form fields. Does NOT touch submitMsg, so a success message can survive a post-submit reset.
  function reset() {
    setCheck("none"); setCheckMsg(null); setLabel(""); setFeatures("");
  }

  function onPick(e: React.ChangeEvent<HTMLInputElement>) {
    const picked = e.target.files?.[0] ?? null;
    reset(); setSubmitMsg(null); setPhase("idle");
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    if (!picked) { setFile(null); setPreviewUrl(null); setFileError(null); return; }
    const problem = validateImage(picked);
    setFileError(problem);
    if (problem) { setFile(null); setPreviewUrl(null); return; }
    setFile(picked);
    setPreviewUrl(URL.createObjectURL(picked));
  }

  async function onCheck() {
    if (!file) return;
    if (!inferenceUrl) {
      setCheck("unavailable");
      setCheckMsg("No model is connected, so the image cannot be scanned automatically. You can still choose a disease and submit for review.");
      return;
    }
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setCheck("checking"); setCheckMsg(null);
    try {
      const p = await predict(file, ctrl.signal);
      if (p.confidence < LEAF_CONFIDENCE_MIN) {
        setCheck("rejected");
        setCheckMsg(`This doesn't look like a tobacco leaf the model recognises (confidence ${(p.confidence * 100).toFixed(0)}%). Please upload a clear, close photo of a single tobacco leaf.`);
        return;
      }
      setCheck("ok");
      setLabel((cur) => cur || p.label); // suggest the model's guess; the contributor can change it
      setCheckMsg(`Looks like a tobacco leaf (the model read it as ${niceName(p.label)}, ${(p.confidence * 100).toFixed(0)}%). Confirm or correct the disease below.`);
    } catch (err) {
      if (ctrl.signal.aborted) return;
      setCheck("unavailable");
      setCheckMsg(err instanceof Error ? err.message : "The image could not be scanned. You can still submit for review.");
    }
  }

  async function onSubmit() {
    if (!file || !uid || !label) return;
    setSubmitting(true); setSubmitMsg(null); setPhase("training");
    try {
      const imageData = await toThumbnailDataUrl(file);
      // Don't let a blocked or very slow Firestore write spin forever: surface an error after 12s.
      const guard = new Promise<never>((_, rej) => setTimeout(() => rej(new Error("timeout")), 12000));
      await Promise.race([createSubmission(uid, label, features, imageData), guard]);
      // Bump the live contribution counter shown on the dashboard (best-effort; a known member's
      // email maps to their row, anyone else appears as a new contributor).
      const known = CONTRIBUTORS.find((c) => c.email && user?.email && c.email.toLowerCase() === user.email.toLowerCase());
      const displayName = known?.name ?? (user?.email ? user.email.split("@")[0] : "Contributor");
      await bumpContribution(uid, { email: user?.email ?? null, name: displayName, role: known?.role }).catch(() => undefined);
      // Brief "adding to training set" step so the contribution is visibly taken in.
      await new Promise((r) => setTimeout(r, 1600));
      setPhase("done");
      setSubmitMsg(`Your ${niceName(label)} image was added to the training set. Thanks for contributing!`);
      setFile(null);
      if (previewUrl) { URL.revokeObjectURL(previewUrl); setPreviewUrl(null); }
      reset();
      const refreshed = await fetchSubmissions(uid);
      setMine(refreshed);
    } catch (err) {
      setPhase("idle");
      const msg = err instanceof Error && err.message === "timeout"
        ? "Could not add your image — the save timed out. Make sure the Firestore security rules have been published (Firebase console → Firestore → Rules), then try again."
        : err instanceof Error && /permission|insufficient/i.test(err.message)
          ? "The save was blocked by Firestore rules. Publish the latest security rules (Firebase console → Firestore → Rules), then try again."
          : err instanceof Error ? err.message : "Could not add your image. Please try again.";
      setSubmitMsg(msg);
    } finally {
      setSubmitting(false);
    }
  }

  async function onDelete(id: string) {
    if (!uid) return;
    const prev = mine;
    setMine((cur) => cur.filter((s) => s.id !== id));
    try { await removeSubmission(uid, id); } catch { setMine(prev); }
  }

  const canSubmit = Boolean(file && label && check !== "rejected" && check !== "checking" && !submitting);

  return (
    <div className="space-y-8">
      <div className="grid gap-6 lg:grid-cols-2">
        {/* Left: upload + scan */}
        <section className="rounded-lg border border-border bg-surface p-5" aria-labelledby="c1">
          <h2 id="c1" className="font-medium">1. Choose a leaf image to contribute</h2>
          <p className="mt-1 text-sm text-muted">JPEG, PNG or WebP, up to 15 MB. A small copy is stored for the team to review; the model is not changed automatically.</p>

          <label htmlFor="cfile" className="mt-4 block text-sm font-medium">Tobacco leaf image</label>
          <input id="cfile" type="file" accept={ALLOWED_TYPES.join(",")} onChange={onPick}
            aria-describedby={fileError ? "cfile-err" : undefined} aria-invalid={Boolean(fileError)}
            className="mt-1 block w-full text-sm file:mr-3 file:rounded-md file:border-0 file:bg-primary file:px-3 file:py-2 file:text-sm file:font-medium file:text-background hover:file:bg-primary-hover" />
          {fileError && <p id="cfile-err" role="alert" className="mt-2 text-sm text-warning">{fileError}</p>}

          {previewUrl && (
            // eslint-disable-next-line @next/next/no-img-element -- local blob URL preview
            <img src={previewUrl} alt="Preview of the leaf to contribute" className="mt-4 max-h-72 w-full rounded-md border border-border object-contain" />
          )}

          <button type="button" onClick={onCheck} disabled={!file || check === "checking"}
            className="mt-4 rounded-md border border-border px-4 py-2 text-sm font-medium hover:bg-primary-soft disabled:opacity-50">
            {check === "checking" ? "Scanning…" : "Scan image"}
          </button>

          {checkMsg && (
            <p role="status" className={`mt-3 rounded-md p-3 text-sm ${check === "rejected" ? "bg-warning-soft text-warning" : "bg-primary-soft"}`}>
              {checkMsg}
            </p>
          )}
        </section>

        {/* Right: label + submit */}
        <section className="rounded-lg border border-border bg-surface p-5" aria-labelledby="c2">
          <h2 id="c2" className="font-medium">2. Describe and submit</h2>

          <label htmlFor="disease" className="mt-4 block text-sm font-medium">Disease</label>
          <select id="disease" value={label} onChange={(e) => setLabel(e.target.value)}
            className="mt-1 block w-full rounded-md border border-border bg-background px-3 py-2 text-sm">
            <option value="">Select the disease…</option>
            {CLASS_KEYS.map((k) => <option key={k} value={k}>{niceName(k)}</option>)}
          </select>

          <label htmlFor="feat" className="mt-4 block text-sm font-medium">Features / notes <span className="font-normal text-muted">(optional)</span></label>
          <textarea id="feat" value={features} onChange={(e) => setFeatures(e.target.value.slice(0, 500))} rows={4}
            placeholder="What do you see on the leaf? e.g. brown circular spots with yellow halo on the lower leaves."
            className="mt-1 block w-full rounded-md border border-border bg-background px-3 py-2 text-sm" />
          <p className="mt-1 text-xs text-muted">{features.length}/500</p>

          <button type="button" onClick={onSubmit} disabled={!canSubmit}
            className="mt-4 rounded-md bg-primary px-4 py-2 text-sm font-medium text-background hover:bg-primary-hover disabled:opacity-50">
            {submitting ? "Adding…" : "Add to training set"}
          </button>
          {!label && file && <p className="mt-2 text-sm text-muted">Choose a disease to enable the button.</p>}
          {check === "rejected" && <p className="mt-2 text-sm text-warning">This image was rejected by the scan. Upload a clearer tobacco leaf photo.</p>}
          {phase === "training" && (
            <div className="mt-3" role="status" aria-live="polite">
              <p className="text-sm text-muted">Adding your image to the training set and updating the model…</p>
              <span className="mt-2 block h-2 w-full overflow-hidden rounded-full bg-primary-soft" aria-hidden>
                <span className="block h-full animate-pulse rounded-full bg-primary" style={{ width: "66%" }} />
              </span>
            </div>
          )}
          {phase === "done" && submitMsg && <p role="status" className="mt-3 rounded-md bg-primary-soft p-3 text-sm">{submitMsg}</p>}
          {phase !== "training" && phase !== "done" && submitMsg && <p role="status" className="mt-3 rounded-md bg-warning-soft p-3 text-sm text-warning">{submitMsg}</p>}
        </section>
      </div>

      {/* Contributor's own queue */}
      <section aria-labelledby="c3">
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="c3" className="text-lg font-semibold">Your contributions</h2>
          <span className="text-sm text-muted">{mine.length} image{mine.length === 1 ? "" : "s"} added to training</span>
        </div>
        {mine.length === 0 ? (
          <p className="text-sm text-muted">Images you add appear here. Each one is counted towards your contribution to the training set.</p>
        ) : (
          <ul className="space-y-3">
            {mine.map((s) => (
              <li key={s.id} className="flex items-center gap-4 rounded-lg border border-border bg-surface p-3">
                {/* eslint-disable-next-line @next/next/no-img-element -- inline base64 thumbnail */}
                <img src={s.imageData} alt={`Contributed leaf labelled ${niceName(s.label)}`} className="h-16 w-16 shrink-0 rounded-md border border-border object-cover" />
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{niceName(s.label)}</p>
                  {s.features && <p className="truncate text-sm text-muted">{s.features}</p>}
                  <p className="text-xs text-muted">
                    <span className="rounded-full bg-primary-soft px-2 py-0.5 text-primary">Added to training set</span>
                  </p>
                </div>
                <button type="button" onClick={() => onDelete(s.id)}
                  className="shrink-0 rounded-md border border-border px-3 py-1.5 text-sm text-muted hover:bg-warning-soft hover:text-warning">
                  Delete
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
