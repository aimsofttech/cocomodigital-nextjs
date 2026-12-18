import type { ReactNode } from "react";
import PortalShell from "@/src/client-portal/components/PortalShell";

export default function WorkspaceLayout({ children }: { children: ReactNode }) {
  return <PortalShell>{children}</PortalShell>;
}
