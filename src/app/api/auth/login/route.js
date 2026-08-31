import { NextResponse } from "next/server";
import { checkCredentials, createSessionToken, SESSION_COOKIE_NAME, SESSION_MAX_AGE } from "@/lib/auth";

export async function POST(req) {
  const body = await req.json().catch(() => null);
  const user = body?.user;
  const password = body?.password;

  if (!user || !password) {
    return NextResponse.json({ error: "Usuario e senha sao obrigatorios." }, { status: 400 });
  }

  if (!checkCredentials(user, password)) {
    return NextResponse.json({ error: "Usuario ou senha invalidos." }, { status: 401 });
  }

  const token = await createSessionToken(user);
  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_MAX_AGE,
  });
  return res;
}
