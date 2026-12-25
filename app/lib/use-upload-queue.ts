import { useEffect, useEffectEvent, useRef, useState } from "react";

/** One request's worth of files: servers and Vercel functions cap the whole request, not each file. */
const BATCH_BYTES = 4 * 1024 * 1024;

/** The next files to send together: as many as fit in `BATCH_BYTES`, always at least one. */
function takeBatch(queue: File[]) {
  let size = 0;
  let count = 0;
  while (count < queue.length && (count === 0 || size + queue[count].size <= BATCH_BYTES)) size += queue[count++].size;
  return queue.splice(0, count);
}

/**
 * Sends picked files through a fetcher in small requests, one after the other, so choosing many
 * photos can't go over the server's request limit. `error` collects what went wrong in any of them.
 */
export function useUploadQueue(fetcher: { state: "idle" | "submitting" | "loading"; data?: { error: string | null } }, send: (files: File[]) => void) {
  const queue = useRef<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const next = () => {
    const batch = takeBatch(queue.current);
    setBusy(batch.length > 0);
    if (batch.length) send(batch);
  };
  const finished = useEffectEvent((data: { error: string | null }) => {
    const { error } = data;
    if (error) setErrors((all) => (all.includes(error) ? all : [...all, error]));
    next();
  });
  useEffect(() => {
    if (fetcher.state === "idle" && fetcher.data) finished(fetcher.data);
  }, [fetcher.state, fetcher.data]);
  const add = (files: FileList | File[] | null) => {
    if (!files?.length) return;
    queue.current.push(...Array.from(files));
    if (busy) return;
    setErrors([]);
    next();
  };
  return { add, busy, error: errors.join(" · ") || null };
}
