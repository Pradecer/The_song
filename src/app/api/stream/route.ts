import { NextRequest, NextResponse } from "next/server";

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const id = searchParams.get("id");

  if (!id) {
    return NextResponse.json({ error: "Missing 'id' parameter" }, { status: 400 });
  }

  // Public Invidious instance.
  // You might want to rotate these or find a more stable one for production.
  const instance = "https://invidious.nerdvpn.de";

  try {
    const res = await fetch(`${instance}/api/v1/videos/${id}`);

    if (!res.ok) {
      // Fallback instance if first one fails
      const fallbackInstance = "https://inv.tux.pizza";
      const fallbackRes = await fetch(`${fallbackInstance}/api/v1/videos/${id}`);
      if(!fallbackRes.ok) {
        throw new Error("Failed to fetch from primary and fallback instances");
      }

      const fallbackData = await fallbackRes.json();
      const adaptiveFormats = fallbackData.adaptiveFormats;
      if (!adaptiveFormats || adaptiveFormats.length === 0) {
        throw new Error("No adaptive formats found");
      }

      const audioFormats = adaptiveFormats.filter((f: any) => f.type.startsWith("audio/webm"));
      if (!audioFormats || audioFormats.length === 0) {
        throw new Error("No webm audio formats found");
      }

      const bestAudio = audioFormats.reduce((prev: any, current: any) => {
        return (prev.bitrate > current.bitrate) ? prev : current;
      });

      return NextResponse.redirect(bestAudio.url, 302);
    }

    const data = await res.json();

    const adaptiveFormats = data.adaptiveFormats;
    if (!adaptiveFormats || adaptiveFormats.length === 0) {
      throw new Error("No adaptive formats found");
    }

    // Filter for audio only (webm/opus is usually best for native audio tags)
    const audioFormats = adaptiveFormats.filter((f: any) => f.type.startsWith("audio/webm"));

    if (!audioFormats || audioFormats.length === 0) {
        // try m4a if webm not found
        const m4aFormats = adaptiveFormats.filter((f: any) => f.type.startsWith("audio/mp4"));
        if (!m4aFormats || m4aFormats.length === 0) {
            throw new Error("No audio formats found");
        }
        const bestAudio = m4aFormats.reduce((prev: any, current: any) => {
            return (prev.bitrate > current.bitrate) ? prev : current;
        });
        return NextResponse.redirect(bestAudio.url, 302);
    }

    // Sort by highest bitrate or just take the first one (often sorted by default)
    const bestAudio = audioFormats.reduce((prev: any, current: any) => {
        return (prev.bitrate > current.bitrate) ? prev : current;
    });

    return NextResponse.redirect(bestAudio.url, 302);

  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
