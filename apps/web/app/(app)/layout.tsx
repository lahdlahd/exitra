import { Suspense } from "react";
import { AppShell } from "@/components/AppShell";

/** The application: left sidebar with every feature, network switch and wallet top right. */
export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <Suspense fallback={null}>
      <AppShell>{children}</AppShell>
    </Suspense>
  );
}
