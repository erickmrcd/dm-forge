"use client";

import Link from "next/link";
import { useActionState } from "react";

export type ActionState = { error?: string };

export type FormField = {
  name: string;
  label: string;
  type?: "text" | "number" | "textarea" | "select" | "hidden";
  required?: boolean;
  wide?: boolean;
  placeholder?: string;
  min?: number;
  max?: number;
  options?: Array<{ label: string; value: string }>;
};

export function EntityForm({
  action,
  fields,
  values = {},
  submitLabel,
  cancelHref,
}: {
  action: (state: ActionState, formData: FormData) => Promise<ActionState>;
  fields: FormField[];
  values?: Record<string, unknown>;
  submitLabel: string;
  cancelHref: string;
}) {
  const [state, formAction, pending] = useActionState(action, {});

  return (
    <form action={formAction} className="card form-card">
      {state.error ? <p className="form-error">{state.error}</p> : null}
      <div className="form-grid">
        {fields.map((field) => {
          const rawValue = values[field.name];
          const value =
            typeof rawValue === "string" || typeof rawValue === "number" ? rawValue : "";
          if (field.type === "hidden") {
            return <input key={field.name} type="hidden" name={field.name} value={value} />;
          }
          return (
            <div className={`field${field.wide ? " field-wide" : ""}`} key={field.name}>
              <label htmlFor={field.name}>{field.label}</label>
              {field.type === "textarea" ? (
                <textarea
                  className="input"
                  defaultValue={value}
                  id={field.name}
                  name={field.name}
                  placeholder={field.placeholder}
                  required={field.required}
                />
              ) : field.type === "select" ? (
                <select
                  className="input"
                  defaultValue={value}
                  id={field.name}
                  name={field.name}
                  required={field.required}
                >
                  {field.options?.map((option) => (
                    <option value={option.value} key={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  className="input"
                  defaultValue={value}
                  id={field.name}
                  max={field.max}
                  min={field.min}
                  name={field.name}
                  placeholder={field.placeholder}
                  required={field.required}
                  type={field.type ?? "text"}
                />
              )}
            </div>
          );
        })}
      </div>
      <div className="form-actions">
        <button className="button button-primary" disabled={pending} type="submit">
          {pending ? "Saving…" : submitLabel}
        </button>
        <Link className="button" href={cancelHref}>
          Cancel
        </Link>
      </div>
    </form>
  );
}
