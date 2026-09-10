"use client";

import Link from "next/link";
import { type FormEvent, useRef, useState } from "react";
import {
  PDF_CONTENT_TYPES,
  PDF_CONTENT_TYPE_LABELS,
  type PdfContentType,
} from "@/features/pdf-import/content-types";

type UploadPhase = "idle" | "uploading" | "finalizing" | "analyzing" | "cancelled" | "error";

type UploadErrorResponse = {
  error?: {
    code?: string;
    message?: string;
    existingJobId?: string;
  };
};

type UploadSuccessResponse = {
  importJobId: string;
  importJobIds: string[];
  redirectUrl: string;
};

function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function encoded(value: FormDataEntryValue | null): string {
  return encodeURIComponent(typeof value === "string" ? value : "");
}

function parseJson<T>(value: string): T | undefined {
  try {
    return JSON.parse(value) as T;
  } catch {
    return undefined;
  }
}

export function UploadForm({ maximumUploadMb }: { maximumUploadMb: number }) {
  const requestRef = useRef<XMLHttpRequest | null>(null);
  const redirectTimerRef = useRef<number | null>(null);
  const [phase, setPhase] = useState<UploadPhase>("idle");
  const [filename, setFilename] = useState("");
  const [sentBytes, setSentBytes] = useState(0);
  const [totalBytes, setTotalBytes] = useState(0);
  const [error, setError] = useState<string>();
  const [existingJobId, setExistingJobId] = useState<string>();
  const [selectedContentTypes, setSelectedContentTypes] = useState<PdfContentType[]>(["MONSTERS"]);
  const busy = phase === "uploading" || phase === "finalizing" || phase === "analyzing";
  const percentage = totalBytes ? Math.min(100, Math.round((sentBytes / totalBytes) * 100)) : 0;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const fileInput = form.elements.namedItem("document") as HTMLInputElement | null;
    const file = fileInput?.files?.[0];
    if (!file) {
      setPhase("error");
      setError("Selecciona un PDF para importar.");
      return;
    }
    if (file.size > maximumUploadMb * 1024 * 1024) {
      setPhase("error");
      setError(`El PDF supera el tamaño máximo permitido de ${maximumUploadMb} MB.`);
      return;
    }

    const fields = new FormData(form);
    const contentTypes = fields
      .getAll("contentTypes")
      .filter((value): value is string => typeof value === "string");
    if (!contentTypes.length) {
      setPhase("error");
      setError("Selecciona al menos un tipo de contenido.");
      return;
    }
    const xhr = new XMLHttpRequest();
    requestRef.current = xhr;
    setFilename(file.name);
    setSentBytes(0);
    setTotalBytes(file.size);
    setError(undefined);
    setExistingJobId(undefined);
    setPhase("uploading");

    xhr.open("POST", "/api/private-documents/upload");
    xhr.setRequestHeader("Content-Type", "application/pdf");
    xhr.setRequestHeader("X-DMForge-Filename", encodeURIComponent(file.name));
    xhr.setRequestHeader("X-DMForge-Title", encoded(fields.get("title")));
    xhr.setRequestHeader("X-DMForge-Short-Name", encoded(fields.get("shortName")));
    xhr.setRequestHeader("X-DMForge-Publisher", encoded(fields.get("publisher")));
    xhr.setRequestHeader("X-DMForge-Ruleset", String(fields.get("ruleset") ?? ""));
    xhr.setRequestHeader("X-DMForge-Language", String(fields.get("language") ?? ""));
    xhr.setRequestHeader("X-DMForge-Content-Types", contentTypes.join(","));

    xhr.upload.onprogress = (progressEvent) => {
      const total = progressEvent.lengthComputable ? progressEvent.total : file.size;
      setSentBytes(progressEvent.loaded);
      setTotalBytes(total);
      if (total > 0 && progressEvent.loaded >= total) setPhase("finalizing");
    };
    xhr.onload = () => {
      requestRef.current = null;
      if (xhr.status >= 200 && xhr.status < 300) {
        const response = parseJson<UploadSuccessResponse>(xhr.responseText);
        if (!response?.redirectUrl) {
          setPhase("error");
          setError("El servidor guardó el PDF pero devolvió una respuesta no válida.");
          return;
        }
        setSentBytes(file.size);
        setPhase("analyzing");
        redirectTimerRef.current = window.setTimeout(() => {
          window.location.assign(response.redirectUrl);
        }, 650);
        return;
      }
      const response = parseJson<UploadErrorResponse>(xhr.responseText);
      setExistingJobId(response?.error?.existingJobId);
      setError(response?.error?.message ?? "Error al guardar el documento.");
      setPhase("error");
    };
    xhr.onerror = () => {
      requestRef.current = null;
      setPhase("error");
      setError("No se pudo conectar con el runtime local de DM Forge. Inténtalo de nuevo.");
    };
    xhr.onabort = () => {
      requestRef.current = null;
      setPhase("cancelled");
      setError(undefined);
    };
    xhr.send(file);
  }

  function cancelUpload() {
    if (redirectTimerRef.current !== null) window.clearTimeout(redirectTimerRef.current);
    requestRef.current?.abort();
  }

  function toggleContentType(contentType: PdfContentType) {
    setSelectedContentTypes((current) =>
      current.includes(contentType)
        ? current.filter((item) => item !== contentType)
        : [...current, contentType],
    );
  }

  return (
    <form className="card form-card" onSubmit={submit}>
      {error ? (
        <p className="form-error">
          {error}{" "}
          {existingJobId ? (
            <Link href={`/compendium/import/jobs/${existingJobId}`}>Open existing job.</Link>
          ) : null}
        </p>
      ) : null}
      {phase === "cancelled" ? <p className="form-notice">Upload cancelado.</p> : null}
      <fieldset className="upload-form-fields" disabled={busy}>
        <div className="form-grid">
          <div className="field field-wide">
            <label htmlFor="document">Private PDF</label>
            <input
              className="input"
              id="document"
              name="document"
              type="file"
              accept="application/pdf,.pdf"
              required
            />
            <span className="muted small">Maximum size: {maximumUploadMb} MB.</span>
          </div>
          <fieldset className="field field-wide">
            <legend>Content types</legend>
            <div className="content-type-toolbar">
              <span className="muted small">Select one or more.</span>
              <div className="actions">
                <button
                  className="button button-quiet"
                  onClick={() => setSelectedContentTypes([...PDF_CONTENT_TYPES])}
                  type="button"
                >
                  Select all
                </button>
                <button
                  className="button button-quiet"
                  onClick={() => setSelectedContentTypes([])}
                  type="button"
                >
                  Clear
                </button>
              </div>
            </div>
            <div className="content-type-grid">
              {PDF_CONTENT_TYPES.map((contentType) => (
                <label className="content-type-option" key={contentType}>
                  <input
                    checked={selectedContentTypes.includes(contentType)}
                    name="contentTypes"
                    onChange={() => toggleContentType(contentType)}
                    type="checkbox"
                    value={contentType}
                  />
                  {PDF_CONTENT_TYPE_LABELS[contentType]}
                </label>
              ))}
            </div>
            <span className="muted small">
              The PDF is extracted once. Each selected type gets its own review queue.
            </span>
          </fieldset>
          <div className="field">
            <label htmlFor="title">Book title</label>
            <input className="input" id="title" name="title" maxLength={200} required />
          </div>
          <div className="field">
            <label htmlFor="shortName">Short name (optional)</label>
            <input className="input" id="shortName" name="shortName" maxLength={80} />
          </div>
          <div className="field">
            <label htmlFor="publisher">Publisher (optional)</label>
            <input className="input" id="publisher" name="publisher" maxLength={160} />
          </div>
          <div className="field">
            <label htmlFor="ruleset">Ruleset</label>
            <select className="input" id="ruleset" name="ruleset" defaultValue="DND_5E_2014">
              <option value="DND_5E_2014">D&amp;D 5e 2014</option>
              <option value="DND_5E_2024">D&amp;D 5e 2024</option>
              <option value="OTHER">Other</option>
            </select>
          </div>
          <div className="field field-wide">
            <label htmlFor="language">OCR language</label>
            <select className="input" id="language" name="language" defaultValue="AUTO">
              <option value="AUTO">Auto</option>
              <option value="ENGLISH">English</option>
              <option value="SPANISH">Spanish</option>
              <option value="ENGLISH_SPANISH">English + Spanish</option>
            </select>
            <span className="muted small">
              Native text is used whenever possible; OCR is selected automatically per page.
            </span>
          </div>
        </div>
      </fieldset>

      {phase !== "idle" && phase !== "error" && phase !== "cancelled" ? (
        <section className="upload-progress" aria-live="polite">
          <strong>{filename}</strong>
          {phase === "analyzing" ? (
            <>
              <span>Upload complete</span>
              <span className="muted">Starting analysis...</span>
            </>
          ) : (
            <>
              <span>{phase === "finalizing" ? "Finalizing upload..." : "Uploading"}</span>
              <progress max={100} value={percentage} aria-label="PDF upload progress" />
              <span>
                {percentage}% · {formatBytes(sentBytes)} / {formatBytes(totalBytes)}
              </span>
            </>
          )}
        </section>
      ) : null}

      <div className="form-actions">
        <button className="button button-primary" disabled={busy} type="submit">
          {phase === "analyzing" ? "Starting analysis..." : "Analyze"}
        </button>
        {phase === "uploading" ? (
          <button className="button button-danger" onClick={cancelUpload} type="button">
            Cancel
          </button>
        ) : null}
        <span className="muted small">
          Upload and analysis are separate; processing starts only after the PDF is safely stored.
        </span>
      </div>
    </form>
  );
}
