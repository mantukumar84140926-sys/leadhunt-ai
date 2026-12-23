import { NextRequest, NextResponse } from "next/server";

const canonicalOrigin = process.env.NEXTAUTH_URL;

export function middleware(request: NextRequest) {
  // NextAuth stores OAuth state in a host-scoped cookie. Keep every
  // production request on the same origin so sign-in and callback cannot
  // split across a deployment alias and the canonical application domain.
  if (process.env.VERCEL_ENV === "production" && canonicalOrigin) {
    const canonical = new URL(canonicalOrigin);
    if (request.nextUrl.origin !== canonical.origin) {
      const destination = new URL(
        `${request.nextUrl.pathname}${request.nextUrl.search}`,
        canonical.origin,
      );
      return NextResponse.redirect(destination, 308);
    }
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
