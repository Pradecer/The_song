import { NextRequest, NextResponse } from "next/server";
import yts from "yt-search";

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const q = searchParams.get("q");

  if (!q) {
    return NextResponse.json({ error: "Missing query parameter 'q'" }, { status: 400 });
  }

  try {
    const r = await yts(q);
    const videos = r.videos.map((v) => ({
      id: v.videoId,
      title: v.title,
      author: v.author.name,
      thumbnail: v.thumbnail,
      duration: v.seconds,
    }));

    return NextResponse.json({ results: videos });
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
