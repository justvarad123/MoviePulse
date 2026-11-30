"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import {
  generateIdeas, refreshOne, refreshEverything, setTrailer, saveBoxOffice, addFilm, type ActionState,
} from "@/app/actions/films";

export function Submit({ children, pendingText, className = "app-btn" }: { children: React.ReactNode; pendingText?: string; className?: string }) {
  const { pending } = useFormStatus();
  return (
    <button className={className} type="submit" disabled={pending} aria-busy={pending}>
      {pending ? pendingText ?? "Working…" : children}
    </button>
  );
}

function Status({ state }: { state: ActionState }) {
  return (
    <p className="app-status" role="status" aria-live="polite">
      {state?.error && <span className="app-error">{state.error}</span>}
      {state?.ok && <span className="app-ok">{state.ok}</span>}
    </p>
  );
}

export function GenerateIdeasForm({ filmId, hasIdeas, disabledReason }: { filmId: number; hasIdeas: boolean; disabledReason?: string }) {
  const [state, action] = useActionState(generateIdeas, undefined);
  if (disabledReason) return <p className="app-muted">{disabledReason}</p>;
  return (
    <form action={action} className="app-inline">
      <input type="hidden" name="filmId" value={filmId} />
      <Submit className="app-btn app-btn-ghost" pendingText="Asking Claude…">{hasIdeas ? "Generate fresh ideas" : "Generate campaign ideas"}</Submit>
      <Status state={state} />
    </form>
  );
}

export function RefreshFilmForm({ filmId }: { filmId: number }) {
  const [state, action] = useActionState(refreshOne, undefined);
  return (
    <form action={action} className="app-inline">
      <input type="hidden" name="filmId" value={filmId} />
      <Submit className="app-btn app-btn-ghost" pendingText="Refreshing…">Refresh data now</Submit>
      <Status state={state} />
    </form>
  );
}

export function RefreshAllForm() {
  const [state, action] = useActionState(refreshEverything, undefined);
  return (
    <form action={action} className="app-inline">
      <Submit pendingText="Refreshing… this can take a minute">Run refresh now</Submit>
      <Status state={state} />
    </form>
  );
}

export function TrailerForm({ filmId, current }: { filmId: number; current: string | null }) {
  const [state, action] = useActionState(setTrailer, undefined);
  return (
    <form action={action} className="app-form app-form-row">
      <input type="hidden" name="filmId" value={filmId} />
      <label>
        <span>Trailer on YouTube</span>
        <input name="trailer" placeholder="Paste a YouTube link" defaultValue={current ? `https://youtu.be/${current}` : ""} />
      </label>
      <Submit className="app-btn app-btn-ghost" pendingText="Saving…">Use this trailer</Submit>
      <Status state={state} />
    </form>
  );
}

export function BoxOfficeForm({ filmId, defaultDay }: { filmId: number; defaultDay: string }) {
  const [state, action] = useActionState(saveBoxOffice, undefined);
  return (
    <form action={action} className="app-form app-form-row">
      <input type="hidden" name="filmId" value={filmId} />
      <label><span>Day</span><input type="date" name="day" defaultValue={defaultDay} required /></label>
      <label><span>All-India gross (₹ Cr)</span><input type="number" name="grossCr" step="0.01" min="0.01" inputMode="decimal" required /></label>
      <label className="app-grow"><span>Source or note</span><input name="note" maxLength={200} placeholder="e.g. producer report" /></label>
      <Submit pendingText="Saving…">Save day</Submit>
      <Status state={state} />
    </form>
  );
}

export function AddFilmForm({ tmdbId, title }: { tmdbId: number; title: string }) {
  const [state, action] = useActionState(addFilm, undefined);
  return (
    <form action={action} className="app-inline">
      <input type="hidden" name="tmdbId" value={tmdbId} />
      <Submit className="app-chip" pendingText="Adding…"><span className="sr-only">Add {title} </span>Add &amp; refresh</Submit>
      <Status state={state} />
    </form>
  );
}
