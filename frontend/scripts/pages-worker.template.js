// Dibuat otomatis oleh scripts/generate-pages-worker.mjs saat build (Pages
// advanced mode). Menyajikan /manifest.webmanifest dan /branding-icons/*
// secara SAME-ORIGIN dari API Worker, dengan fallback ke aset statis.
const API_BASE = __API_BASE__;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/manifest.webmanifest") {
      try {
        const upstream = await fetch(`${API_BASE}/api/branding/manifest`);
        if (upstream.ok) {
          const manifest = await upstream.json();
          manifest.icons = (manifest.icons || []).map((icon) => {
            try {
              const target = new URL(icon.src);
              const sameOriginPath = `/branding-icons${target.pathname.replace("/api/branding", "")}${target.search}`;
              return { ...icon, src: sameOriginPath };
            } catch {
              return icon;
            }
          });
          return new Response(JSON.stringify(manifest), {
            headers: {
              "Content-Type": "application/manifest+json",
              "Cache-Control": "public, max-age=60",
            },
          });
        }
      } catch {
        /* jatuh ke manifest statis */
      }
      return env.ASSETS.fetch(new Request(new URL("/manifest.webmanifest", url), request));
    }

    if (url.pathname.startsWith("/branding-icons/")) {
      const upstreamPath = url.pathname.replace("/branding-icons/", "/api/branding/");
      try {
        const upstream = await fetch(`${API_BASE}${upstreamPath}${url.search}`);
        if (upstream.ok) {
          return new Response(upstream.body, {
            headers: {
              "Content-Type": upstream.headers.get("Content-Type") || "image/png",
              "Cache-Control": "public, max-age=31536000, immutable",
            },
          });
        }
      } catch {
        /* jatuh ke ikon statis */
      }
      return env.ASSETS.fetch(new Request(new URL("/assets/icon-192.png", url), request));
    }

    const response = await env.ASSETS.fetch(request);
    // Fallback SPA untuk deep link bila _redirects tidak ikut diterapkan.
    if (response.status === 404 && request.method === "GET" && (request.headers.get("Accept") || "").includes("text/html")) {
      return env.ASSETS.fetch(new Request(new URL("/index.html", url), request));
    }
    return response;
  },
};
