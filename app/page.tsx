"use client";

import { useEffect, useRef } from "react";

const backendUrl =
  process.env.NEXT_PUBLIC_BACKEND_URL ||
  "https://pulse-messenger-production-e86b.up.railway.app";

const clientScripts = [
  "https://cdn.socket.io/4.7.5/socket.io.min.js",
  "https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.js",
  "/app.js"
];

function loadScript(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = src;
    script.async = false;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error(`Unable to load ${src}`));
    document.body.appendChild(script);
  });
}

export default function Home() {
  const mountRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    const mount = mountRef.current;

    async function boot(): Promise<void> {
      if (!mount) return;
      try {
        const response = await fetch("/legacy.html", { cache: "no-store" });
        if (!response.ok) throw new Error("Unable to load the chat interface.");
        const html = await response.text();
        if (cancelled) return;

        const parsed = new DOMParser().parseFromString(html, "text/html");
        parsed.body.querySelectorAll("script").forEach((script) => script.remove());
        mount.innerHTML = parsed.body.innerHTML;
        window.__MAINTENANCE__ = false;
        window.PULSE_CONFIG = { backendUrl };

        for (const src of clientScripts) {
          await loadScript(src);
          if (cancelled) return;
        }
      } catch (error) {
        if (!cancelled) {
          mount.textContent =
            error instanceof Error && error.message
              ? error.message
              : "Unable to start Tea.";
          mount.setAttribute("role", "alert");
        }
      }
    }

    boot();
    return () => {
      cancelled = true;
    };
  }, []);

  return <div ref={mountRef} id="tea-app" />;
}
