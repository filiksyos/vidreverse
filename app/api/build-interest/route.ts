export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const id = body?.id;
  const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : null;
  const price = body?.price ?? null;
  if (typeof id !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)
    || (email !== null && (email.length > 254 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)))
    || (price !== null && (!Number.isInteger(price) || price < 0 || price > 50))) {
    return new Response(null, { status: 400 });
  }
  const { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, VIDREVERSE_CACHE_TOKEN } = process.env;
  if (!SUPABASE_URL || !SUPABASE_PUBLISHABLE_KEY || !VIDREVERSE_CACHE_TOKEN) return new Response(null, { status: 503 });
  const result = await fetch(new URL("/rest/v1/rpc/vidreverse_record_build_interest", SUPABASE_URL), {
    method: "POST",
    headers: { apikey: SUPABASE_PUBLISHABLE_KEY, "Content-Type": "application/json" },
    body: JSON.stringify({ p_token: VIDREVERSE_CACHE_TOKEN, p_id: id, p_email: email, p_price: price }),
    signal: AbortSignal.timeout(8000),
  }).catch(() => null);
  return new Response(null, { status: result?.ok ? 204 : 503 });
}
