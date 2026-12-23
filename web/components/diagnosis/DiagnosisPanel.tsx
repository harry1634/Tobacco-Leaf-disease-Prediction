"use client";

import { addDoc, collection, serverTimestamp } from "firebase/firestore";
import { useEffect, useRef, useState } from "react";
import { useAuth } from "@/hooks/useAuth";
import { getFirebaseDb } from "@/lib/firebase";
import { DISEASES, niceName } from "@/lib/diseases";
import { ALLOWED_TYPES,inferenceUrl, predict, shrinkForUpload, validateImage, type Prediction } from "@/lib/inference";
import { saveImage } from "@/lib/imageStore";

type Status = "idle" | "running" | "done" | "error";

// How to read the model's confidence. The bands are plain-language guidance, not guarantees: on the project's held-out
// photos, answers shown at 90% or more were right far more often than answers shown below 50%, but the test set is small.
function confidenceBand(c: number): { label: string; message: string; warn: boolean } {
  if (c >= 0.9) return { label: "High", warn: false, message: "The model is fairly sure. It is still an estimate, so confirm with an expert before acting." };
  if (c >= 0.7) return { label: "Moderate", warn: false, message: "The model leans this way, but other conditions are possible. Check the other guesses below." };
  if (c >= 0.5) return { label: "Low", warn: true, message: "The model is not very sure. Compare the other guesses below and try a clearer photo." };
  return { label: "Very low", warn: true, message: "The model could not decide. Treat this as unknown, and try a closer, sharper photo of one affected area in good light." };
}

export function DiagnosisPanel() {
  const { user } = useAuth();
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [status, setStatus] = useState<Status>("idle");
  const [result, setResult] = useState<Prediction | null>(null);
  const [runError, setRunError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  // Release the preview's memory when it changes or the page closes.
  useEffect(() => () => { if (previewUrl) URL.revokeObjectURL(previewUrl); }, [previewUrl]);
  useEffect(() => () => abortRef.current?.abort(), []);

  function onPick(e: React.ChangeEvent<HTMLInputElement>) {
    const picked = e.target.files?.[0] ?? null;
    setResult(null); setRunError(null); setStatus("idle");
    if (!picked) { setFile(null); setPreviewUrl(null); setFileError(null); return; }
    const problem = validateImage(picked);
    setFileError(problem);
    if (problem) { setFile(null); setPreviewUrl(null); return; }
    setFile(picked);
    setPreviewUrl(URL.createObjectURL(picked));
  }

  async function onDiagnose() {
    if (!file || !user) return;
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setStatus("running"); setRunError(null); setResult(null);
    try {
      const p = await predict(file, ctrl.signal);
      setResult(p); setStatus("done");
      // Save metadata (label + confidence) to Firestore, and keep the image locally in this browser
      // (IndexedDB) under the same id, so the history page can show a thumbnail. The image is never uploaded.
      try {
        const ref = await addDoc(collection(getFirebaseDb(), "users", user.uid, "predictions"), {
          label: p.label, confidence: p.confidence, ...(p.modelVersion ? { modelVersion: p.modelVersion } : {}), createdAt: serverTimestamp(),
        });
        await saveImage(ref.id, await shrinkForUpload(file));
      } catch {
        // Saving history is best-effort: a failure here must not break the diagnosis the user just saw.
      }
    } catch (err) {
      if (ctrl.signal.aborted) return;
      setRunError(err instanceof Error ? err.message : "Prediction failed.");
      setStatus("error");
    }
  }

  const connected = Boolean(inferenceUrl);
  const info = result ? DISEASES[result.label] : undefined;
  const band = result ? confidenceBand(result.confidence) : null;

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <section className="rounded-lg border border-border bg-surface p-5" aria-labelledby="up">
        <h2 id="up" className="font-medium">1. Choose a leaf image</h2>
        <p className="mt-1 text-sm text-muted">JPEG, PNG or WebP, up to 15 MB (large photos are shrunk before sending). The image stays in your browser and is not uploaded unless a model service is connected.</p>
        <div className="mt-3 rounded-md bg-warning-soft p-3 text-sm text-warning" role="note">
          <p className="font-medium">Research demo - not for real crop decisions.</p>
          <p className="mt-1">This model learned from a limited 16-class tobacco-leaf research dataset. It can be confidently wrong on real field photos, other cameras/lighting, or leaves outside those 16 classes. The deployed model was trained on all available photos, so it has no independent held-out score. Confirm with a local agronomist or lab before acting.</p>
        </div>
        <label htmlFor="leaf" className="mt-4 block text-sm font-medium">Tobacco leaf image</label>
        <input id="leaf" type="file" accept={ALLOWED_TYPES.join(",")} onChange={onPick}
          aria-describedby={fileError ? "leaf-err" : undefined} aria-invalid={Boolean(fileError)}
          className="mt-1 block w-full text-sm file:mr-3 file:rounded-md file:border-0 file:bg-primary file:px-3 file:py-2 file:text-sm file:font-medium file:text-background hover:file:bg-primary-hover" />
        {fileError && <p id="leaf-err" role="alert" className="mt-2 text-sm text-warning">{fileError}</p>}
        <details className="mt-3 rounded-md border border-border p-3 text-sm">
          <summary className="cursor-pointer font-medium">Tips for a more reliable result</summary>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-muted">
            <li>Photograph one leaf, filling most of the frame, with the affected area in focus.</li>
            <li>Use daylight without strong shadows, and a plain background.</li>
            <li>Avoid blur, heavy filters and photos of a screen.</li>
            <li>If the result is uncertain, try a second photo of a different spot on the same leaf.</li>
          </ul>
        </details>

        {previewUrl && (
          // eslint-disable-next-line @next/next/no-img-element -- local blob URL preview; next/image cannot optimise it
          <img src={previewUrl} alt="Preview of the selected leaf" className="mt-4 max-h-80 w-full rounded-md border border-border object-contain" />
        )}

        <button type="button" onClick={onDiagnose} disabled={!file || !connected || status === "running"}
          className="mt-4 rounded-md bg-primary px-4 py-2 text-sm font-medium text-background hover:bg-primary-hover disabled:opacity-50">
          {status === "running" ? "Analyzing..." : "Diagnose"}
        </button>
        {!connected && <p className="mt-2 text-sm text-muted">The Diagnose button is disabled because the model service is not connected.</p>}
      </section>

      <section className="rounded-lg border border-border bg-surface p-5" aria-labelledby="res" aria-live="polite">
        <h2 id="res" className="font-medium">2. Result</h2>
        {!connected && (
          <div className="mt-3 rounded-md bg-warning-soft p-4 text-sm text-warning">
            <p className="font-medium">Model service not connected.</p>
            <p className="mt-1">Set <code className="font-mono">NEXT_PUBLIC_INFERENCE_URL</code> (or use the deployed API route) to enable diagnosis. This page does not show simulated predictions.</p>
          </div>
        )}
        {connected && status === "idle" && <p className="mt-3 text-sm text-muted">Choose an image and press Diagnose.</p>}
        {status === "running" && <p role="status" className="mt-3 text-sm text-muted">Waiting for the model...</p>}
        {status === "error" && <p role="alert" className="mt-3 rounded-md bg-warning-soft p-3 text-sm text-warning">{runError}</p>}
        {status === "done" && result && (
          <div className="mt-3 space-y-3">
            <dl>
              <dt className="text-sm text-muted">{result.confidence < 0.5 ? "Most likely (uncertain)" : "Predicted class"}</dt>
              <dd className="text-xl font-semibold">{niceName(result.label)}</dd>
              {info && <dd className="text-sm text-muted">Model label: {result.label}</dd>}
            </dl>
            {info && (
              <div className="rounded-md border border-border p-4 text-sm">
                <p className="font-medium">
                  What is this?{" "}
                  <span className="ml-1 rounded-full bg-primary-soft px-2 py-0.5 text-xs font-medium">
                    Cause: {info.cause}{info.agent ? ` (${info.agent})` : ""}
                  </span>
                </p>
                <p className="mt-2">{info.summary}</p>
                <p className="mt-2"><span className="font-medium">What it usually looks like: </span>{info.signs}</p>
              </div>
            )}
            <dl>
              <dt className="text-sm text-muted">Confidence</dt>
              <dd>
                <span className="text-xl font-semibold">{(result.confidence * 100).toFixed(1)}%</span>
                {band && <span className="ml-2 rounded-full bg-primary-soft px-2 py-0.5 text-xs font-medium">{band.label}</span>}
                <span className="mt-1 block h-2 w-full overflow-hidden rounded-full bg-primary-soft" aria-hidden><span className="block h-full bg-primary" style={{ width: `${result.confidence * 100}%` }} /></span>
                <span className="mt-1 block text-xs text-muted">How sure the model is, averaged over four views of your photo. It is judged against the project&apos;s own photos, so pictures from other cameras or lighting can look less certain.</span>
              </dd>
            </dl>
            {band && (
              <p role="status" className={`rounded-md p-3 text-sm ${band.warn ? "bg-warning-soft text-warning" : "bg-primary-soft"}`}>
                {band.message}
              </p>
            )}
            {result.top && result.top.length > 1 && (
              <dl>
                <dt className="text-sm text-muted">Top guesses</dt>
                <dd>
                  <ol className="mt-1 space-y-1 text-sm">
                    {result.top.map((g) => (
                      <li key={g.label} className="flex justify-between gap-4">
                        <span>{niceName(g.label)}</span>
                        <span className="tabular-nums text-muted">{(g.confidence * 100).toFixed(1)}%</span>
                      </li>
                    ))}
                  </ol>
                </dd>
              </dl>
            )}
            <p className="text-sm text-muted">
              Research estimate only - not a professional diagnosis. This model only knows 16 tobacco-leaf classes and can be wrong,
              especially on real field photos or unfamiliar cameras/lighting. Confirm with a local agronomist or lab before acting.
              {result.modelVersion ? ` Model: ${result.modelVersion}.` : ""}
            </p>
            <details className="rounded-md border border-border p-3 text-sm">
              <summary className="cursor-pointer font-medium">Why might another AI tool name a different disease?</summary>
              <div className="mt-2 space-y-2 text-muted">
                <p>This model only knows the 16 conditions of one research dataset (tobacco leaves) and has never seen others. A general-purpose AI tool was not trained on this data and may name a condition outside this list, and either tool can be wrong.</p>
                <p>Several tobacco problems look alike (for example frogeye leaf spot, brown spot and weather fleck), so a single photo is often ambiguous. Neither tool is the ground truth: only an expert or a laboratory test can confirm the cause. When the answers disagree, treat both as leads and look at the other guesses above.</p>
              </div>
            </details>
          </div>
        )}
      </section>
    </div>
  );
}
