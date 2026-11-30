import { notFound } from "next/navigation";
import Dashboard from "@/components/Dashboard";
import { themes, getTheme } from "@/lib/themes";

export function generateStaticParams() {
  return themes.map((t) => ({ id: t.id }));
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const theme = getTheme(id);
  return { title: theme ? `${theme.name} template — MoviePulse` : "MoviePulse" };
}

export default async function TemplatePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const theme = getTheme(id);
  if (!theme) notFound();
  return <Dashboard theme={theme} />;
}
