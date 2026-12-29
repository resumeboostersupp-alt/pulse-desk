import { createFileRoute } from "@tanstack/react-router";
import { BUILD_ID, RELEASE_GATE } from "@/lib/build-id";

// The build the server is running. An open page compares it with its own and offers a reload after a deploy
// (2026-12-07: a page left open kept showing a fixed bug because it never loaded the new code).
export const Route = createFileRoute("/api/version")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const { apiJson, limitOutside } = await import("@/lib/api-http");
        return limitOutside(request, "/api/version") ?? apiJson(request, "/api/version", { build: BUILD_ID, gate: RELEASE_GATE }, { cache: "no-store", asOf: null, source: "this deployment" });
      },
    },
  },
});
