import Dashboard from "@/components/Dashboard";
import { getTheme } from "@/lib/themes";

// Studio Archive is the main design. All templates stay available at /templates.
export default function Home() {
  return <Dashboard theme={getTheme("studio-archive")!} />;
}
