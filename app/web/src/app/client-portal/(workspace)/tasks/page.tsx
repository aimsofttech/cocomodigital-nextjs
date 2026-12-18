import { Suspense } from "react";
import TasksView from "@/src/client-portal/views/TasksView";

export const metadata = { title: "Tasks | Cocoma Digital Client Portal" };

export default function Page() {
  // TasksView keeps its filters in the URL (useSearchParams needs Suspense).
  return (
    <Suspense fallback={null}>
      <TasksView />
    </Suspense>
  );
}
