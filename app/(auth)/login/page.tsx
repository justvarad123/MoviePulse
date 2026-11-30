import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import Shell from "@/components/app/Shell";
import AuthForm from "../AuthForm";

export const metadata = { title: "Sign in — MoviePulse" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  if (await getCurrentUser()) redirect("/dashboard");
  const { next } = await searchParams;
  return (
    <Shell>
      <section className="app-auth">
        <h1>Sign in</h1>
        <AuthForm mode="login" next={next} />
        <p className="app-muted">New here? <Link href="/signup">Create an account</Link></p>
      </section>
    </Shell>
  );
}
