/**
 * Triggers the AI agent pipeline on the FastAPI backend and waits until it
 * finishes (the workflow runs in the background and takes ~30-60s).
 *
 * Returns { ok: false, message } if the backend could not be triggered.
 * After a successful wait, callers should re-fetch their opportunity lists.
 */
export async function triggerRefreshAndWait(
  maxWaitMs = 150000
): Promise<{ ok: boolean; message?: string }> {
  let start: Response;
  try {
    start = await fetch("/api/opportunities/refresh", { method: "POST" });
  } catch {
    return { ok: false, message: "Network error while starting refresh" };
  }

  let info: { message?: string; backendMessage?: string } = {};
  try {
    info = await start.json();
  } catch {
    // ignore non-JSON responses
  }

  if (!start.ok) {
    return {
      ok: false,
      message: info.message || info.backendMessage || "Backend trigger failed",
    };
  }

  // Give the backend a moment to flip its running flag before polling.
  await sleep(1500);

  const deadline = Date.now() + maxWaitMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch("/api/opportunities/refresh", {
        cache: "no-store",
      });
      if (res.ok) {
        const data = await res.json();
        if (data.running === false) return { ok: true };
      }
    } catch {
      // keep polling until the deadline
    }
    await sleep(2500);
  }

  // Timed out waiting — let the caller re-fetch anyway so nothing hangs.
  return { ok: true };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
