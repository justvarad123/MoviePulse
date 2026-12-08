"use client";

import { useActionState, useEffect, useRef } from "react";
import { Submit } from "@/components/app/forms";

type State = { ok?: string; error?: string; details?: string[] } | undefined;

/**
 * A form bound to a server action that returns { ok } or { error }. Shows a pending state,
 * the result message, and clears its inputs after success when `reset` is set.
 */
export default function ActionForm({
  action, children, submit, pendingText, className = "app-form app-form-row", buttonClass, reset = false,
}: {
  action: (prev: State, form: FormData) => Promise<State>;
  children?: React.ReactNode; submit: string; pendingText?: string; className?: string; buttonClass?: string; reset?: boolean;
}) {
  const [state, run] = useActionState(action, undefined);
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => { if (reset && state?.ok) ref.current?.reset(); }, [state, reset]);
  return (
    <form ref={ref} action={run} className={className}>
      {children}
      <Submit className={buttonClass ?? "app-btn"} pendingText={pendingText}>{submit}</Submit>
      <p className="app-status" role="status" aria-live="polite">
        {state?.error && <span className="app-error">{state.error}</span>}
        {state?.ok && <span className="app-ok">{state.ok}</span>}
      </p>
      {state?.details && state.details.length > 0 && (
        <ul className="app-status-details">{state.details.map((d) => <li key={d}>{d}</li>)}</ul>
      )}
    </form>
  );
}
