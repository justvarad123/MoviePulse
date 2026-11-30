import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import Shell from "@/components/app/Shell";
import AuthForm from "../AuthForm";

export const metadata = { title: "Create account — MoviePulse" };

export default async function SignupPage() {
  if (await getCurrentUser()) redirect("/dashboard");
  return (
    <Shell>
      <section className="app-auth">
        <h1>Create an account</h1>
        <AuthForm mode="signup" />
        <p className="app-muted">Already have one? <Link href="/login">Sign in</Link></p>
      </section>
    </Shell>
  );
}
