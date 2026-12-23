import { NextResponse } from "next/server";
import { TOKEN_COUNT, TOKEN_MIN } from "@/components/collection/catalogue";

export const dynamic = "force-dynamic";

export function GET(request: Request) {
  const id = TOKEN_MIN + Math.floor(Math.random() * TOKEN_COUNT);
  const response = NextResponse.redirect(new URL(`/punk/${id}`, request.url), 307);
  response.headers.set("Cache-Control", "no-store");
  return response;
}
