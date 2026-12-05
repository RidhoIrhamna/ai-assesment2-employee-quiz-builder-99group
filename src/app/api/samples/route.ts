import { NextResponse } from "next/server";
import { listSampleSummaries } from "@/lib/samples";

export async function GET() {
  return NextResponse.json({
    samples: listSampleSummaries(),
  });
}
