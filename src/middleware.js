import { NextResponse } from "next/server";
import { verifySessionToken, SESSION_COOKIE_NAME } from "./lib/auth";

// Roda em toda request (exceto as listadas em `matcher` abaixo).
// Sem sessao valida -> redireciona pra /login (paginas) ou 401 (API).
export async function middleware(req) {
  const { pathname } = req.nextUrl;

  const isPublic = pathname === "/login" || pathname.startsWith("/api/auth/");
  if (isPublic) return NextResponse.next();

  const token = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  const session = await verifySessionToken(token);

  if (!session) {
    if (pathname.startsWith("/api/")) {
      return NextResponse.json({ error: "Nao autenticado." }, { status: 401 });
    }
    const loginUrl = new URL("/login", req.url);
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.next();
}

export const config = {
  // Aplica a todas as rotas, exceto arquivos estaticos do Next.
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
