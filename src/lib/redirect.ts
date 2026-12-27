import { NextResponse } from "next/server";

export function redirectToPath(path: string, status = 303): NextResponse {
  const target = new URL(path, "http://relative.invalid");
  if (!path.startsWith("/") || target.origin !== "http://relative.invalid") {
    throw new Error("Redirect target must be an origin-relative path.");
  }
  return new NextResponse(null, {
    status,
    headers: { Location: `${target.pathname}${target.search}${target.hash}` },
  });
}
