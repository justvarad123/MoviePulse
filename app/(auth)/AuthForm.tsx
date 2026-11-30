"use client";

import { useActionState } from "react";
import { signIn, signUp, type FormState } from "@/app/actions/auth";
import { Submit } from "@/components/app/forms";

export default function AuthForm({ mode, next }: { mode: "login" | "signup"; next?: string }) {
  const [state, action] = useActionState<FormState, FormData>(mode === "login" ? signIn : signUp, undefined);
  const f = state?.fields ?? {};
  return (
    <form action={action} className="app-form" noValidate>
      {mode === "signup" && (
        <label>
          <span>Name</span>
          <input name="name" autoComplete="name" required defaultValue={f.name} />
        </label>
      )}
      <label>
        <span>Email</span>
        <input name="email" type="email" autoComplete="email" required defaultValue={f.email} />
      </label>
      <label>
        <span>Password</span>
        <input name="password" type="password" required minLength={mode === "signup" ? 10 : undefined}
          autoComplete={mode === "signup" ? "new-password" : "current-password"} />
        {mode === "signup" && <small className="app-sub">At least 10 characters</small>}
      </label>
      {next && <input type="hidden" name="next" value={next} />}
      <p className="app-status" role="alert">{state?.error && <span className="app-error">{state.error}</span>}</p>
      <Submit pendingText={mode === "login" ? "Signing in…" : "Creating account…"}>
        {mode === "login" ? "Sign in" : "Create account"}
      </Submit>
    </form>
  );
}
