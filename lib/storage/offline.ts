let setup: Promise<void> | undefined;

export function warmOfflineAssets() {
  if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator))
    return Promise.resolve();
  setup ??= (async () => {
    await navigator.serviceWorker.register("/offline.js", {
      updateViaCache: "none",
    });
    const registration = await navigator.serviceWorker.ready;
    const worker = registration.active;
    if (!worker) return;
    const channel = new MessageChannel();
    const urls = [
      location.pathname,
      "/engines/pdf.worker.min.mjs",
      "/engines/editor.js",
      "/engines/pdfium.wasm",
    ];
    for (const entry of performance.getEntriesByType("resource"))
      urls.push(entry.name);
    await new Promise<void>((resolve) => {
      const timer = window.setTimeout(finish, 15_000);
      function finish() {
        window.clearTimeout(timer);
        channel.port1.close();
        resolve();
      }
      channel.port1.onmessage = finish;
      worker.postMessage({ type: "cacheLoadedAssets", urls }, [channel.port2]);
    });
  })().catch(() => {
    setup = undefined;
  });
  return setup;
}
