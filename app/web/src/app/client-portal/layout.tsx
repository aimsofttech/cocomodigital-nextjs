import type { Metadata } from "next";
import type { ReactNode } from "react";
import { PortalAuthProvider } from "@/src/client-portal/auth/PortalAuthProvider";
import "@/src/client-portal/portal.css";

/* The client portal is a private workspace: keep it out of search engines.
   The root layout skips the marketing header/footer for /client-portal. */
export const metadata: Metadata = {
  title: "Client Portal | Cocoma Digital",
  description: "Track your projects, tasks and deadlines with the Cocoma Digital team.",
  robots: { index: false, follow: false },
};

export default function ClientPortalLayout({ children }: { children: ReactNode }) {
  return <PortalAuthProvider>{children}</PortalAuthProvider>;
}
