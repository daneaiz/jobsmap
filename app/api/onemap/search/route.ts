import { NextResponse } from "next/server";
import { search } from "@/lib/onemap";

// Proxies OneMap search so the account login and token stay on the server.
// Used by "Distance from" to turn a postcode or address into a point.

export async function GET(request: Request) {
  const q = new URL(request.url).searchParams.get("q")?.trim() ?? "";
  if (q.length < 2 || q.length > 80) {
    return NextResponse.json({ error: "Enter 2 to 80 characters." }, { status: 400 });
  }
  try {
    const results = (await search(q)).slice(0, 5);
    return NextResponse.json(
      { results },
      { headers: { "Cache-Control": "public, s-maxage=86400, stale-while-revalidate=604800" } },
    );
  } catch (err) {
    console.error(err);
    return NextResponse.json({ error: "Address search is unavailable right now." }, { status: 502 });
  }
}
