"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePortalAuth } from "../auth/PortalAuthProvider";
import type { PortalContext } from "../services/portalApi";
import { subscribe } from "../services/store";

interface QueryState<T> {
  data: T | null;
  error: Error | null;
  loading: boolean;
  reload: () => void;
}

/**
 * Load portal data for the active brand.
 *
 * - Shows a skeleton only on the first load; later refreshes keep the old
 *   data on screen (no flicker when a comment arrives).
 * - Re-runs when the active brand changes or any portal data changes
 *   (store events today, WebSocket pushes later).
 * - Ignores results that arrive after the inputs changed.
 */
export function usePortalQuery<T>(
  fetcher: (ctx: PortalContext) => Promise<T>,
  deps: unknown[] = [],
): QueryState<T> {
  const { ctx } = usePortalAuth();
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [loading, setLoading] = useState(true);
  const runId = useRef(0);
  const fetcherRef = useRef(fetcher);
  useEffect(() => {
    fetcherRef.current = fetcher;
  });

  const key = ctx ? `${ctx.contactId}:${ctx.clientId}` : "";
  // Callers pass plain values (ids); a string key keeps the callback stable.
  const depKey = JSON.stringify(deps);

  const run = useCallback(
    (initial: boolean) => {
      if (!ctx) return;
      const id = ++runId.current;
      if (initial) setLoading(true);
      fetcherRef
        .current(ctx)
        .then((d) => {
          if (id !== runId.current) return;
          setData(d);
          setError(null);
        })
        .catch((e: unknown) => {
          if (id !== runId.current) return;
          setError(e instanceof Error ? e : new Error(String(e)));
        })
        .finally(() => {
          if (id === runId.current) setLoading(false);
        });
    },
    // ctx is fully described by key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key, depKey],
  );

  useEffect(() => {
    setData(null);
    run(true);
  }, [run]);

  useEffect(() => subscribe(() => run(false)), [run]);

  return { data, error, loading: loading && data === null, reload: () => run(true) };
}
