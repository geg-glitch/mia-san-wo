const ALLOWED_ENDPOINTS = new Set([
  "XML_COORD_REQUEST",
  "XML_DM_REQUEST",
  "XML_STOPFINDER_REQUEST",
]);

export async function onRequestGet({ request }) {
  const incoming = new URL(request.url);
  const endpoint = incoming.searchParams.get("endpoint") || "";

  if (!ALLOWED_ENDPOINTS.has(endpoint)) {
    return new Response(JSON.stringify({ error: "Unsupported endpoint" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  const upstream = new URL(`https://mobile.defas-fgi.de/beg/${endpoint}`);
  for (const [k, v] of incoming.searchParams.entries()) {
    if (k !== "endpoint") {
      upstream.searchParams.set(k, v);
    }
  }

  try {
    const res = await fetch(upstream.toString(), {
      headers: { Accept: "application/json" },
    });
    const body = await res.text();
    return new Response(body, {
      status: res.status,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
        "Access-Control-Allow-Origin": "*",
      },
    });
  } catch (err) {
    return new Response(JSON.stringify({ error: "DEFAS unreachable" }), {
      status: 502,
      headers: { "Content-Type": "application/json" },
    });
  }
}
