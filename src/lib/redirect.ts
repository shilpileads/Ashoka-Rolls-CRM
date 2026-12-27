import { NextResponse } from "next/server";

function firstHeaderValue(headers: Headers, name: string): string | undefined {
  return headers.get(name)?.split(",")[0]?.trim() || undefined;
}

function publicOrigin(request: Request): URL {
  const renderUrl = process.env.RENDER_EXTERNAL_URL ? new URL(process.env.RENDER_EXTERNAL_URL) : undefined;
  const url = new URL(request.url);
  const host = firstHeaderValue(request.headers, "x-forwarded-host") ?? renderUrl?.host;
  const protocol = firstHeaderValue(request.headers, "x-forwarded-proto") ?? renderUrl?.protocol;

  if (host) {
    url.port = "";
    url.host = host;
  }
  if (protocol) {
    if (protocol !== "http" && protocol !== "https" && protocol !== "http:" && protocol !== "https:") {
      throw new Error("Invalid forwarded protocol for redirect.");
    }
    url.protocol = protocol.endsWith(":") ? protocol : `${protocol}:`;
  }
  return new URL(url.origin);
}

export function redirectToPath(path: string, request: Request, status = 303): NextResponse {
  const target = new URL(path, "http://relative.invalid");
  if (!path.startsWith("/") || target.origin !== "http://relative.invalid") {
    throw new Error("Redirect target must be an origin-relative path.");
  }
  return NextResponse.redirect(new URL(`${target.pathname}${target.search}${target.hash}`, publicOrigin(request)), status);
}
