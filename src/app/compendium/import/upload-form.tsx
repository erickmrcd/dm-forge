"use client";

import Link from "next/link";
import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import { createPdfImportAction, type ImportActionState } from "./actions";

const initialState: ImportActionState = {};

function AnalyzeButton() {
  const { pending } = useFormStatus();
  return (
    <button className="button button-primary" disabled={pending} type="submit">
      {pending ? "Uploading…" : "Analyze"}
    </button>
  );
}

export function UploadForm() {
  const [state, action] = useActionState(createPdfImportAction, initialState);
  return (
    <form action={action} className="card form-card">
      {state.error ? (
        <p className="form-error">
          {state.error}{" "}
          {state.existingJobId ? (
            <Link href={`/compendium/import/jobs/${state.existingJobId}`}>Open existing job.</Link>
          ) : null}
        </p>
      ) : null}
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
        </div>
        <fieldset className="field field-wide">
          <legend>Content type</legend>
          <div className="actions">
            <label>
              <input name="contentType" type="radio" value="MONSTERS" defaultChecked /> Monsters
            </label>
            <label>
              <input name="contentType" type="radio" value="SPELLS" /> Spells
            </label>
            <label>
              <input name="contentType" type="radio" value="MAGIC_ITEMS" /> Magic Items
            </label>
            <label>
              <input name="contentType" type="radio" value="CHARACTER_CLASSES" /> Classes /
              Subclasses
            </label>
            <label>
              <input name="contentType" type="radio" value="FEATS" /> Feats
            </label>
            <label>
              <input name="contentType" type="radio" value="SPECIES" /> Species
            </label>
            <label>
              <input name="contentType" type="radio" value="BACKGROUNDS" /> Backgrounds
            </label>
          </div>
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
      <div className="form-actions">
        <AnalyzeButton />
        <span className="muted small">
          The request returns immediately after a local import job is queued.
        </span>
      </div>
    </form>
  );
}
