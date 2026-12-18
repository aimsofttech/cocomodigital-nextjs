import { Suspense } from "react";
import LoginView from "@/src/client-portal/views/LoginView";

export const metadata = { title: "Sign in | Cocoma Digital Client Portal" };

export default function Page() {
  // LoginView reads ?next= with useSearchParams, which needs a Suspense boundary.
  return (
    <Suspense fallback={null}>
      <LoginView />
    </Suspense>
  );
}
