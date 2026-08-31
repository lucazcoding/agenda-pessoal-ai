// Autenticacao simples: usuario/senha fixos (variaveis de ambiente) + cookie de
// sessao assinado com HMAC-SHA256. Sem biblioteca externa, sem banco de sessao.
//
// Usa a Web Crypto API (globalThis.crypto.subtle) em vez do modulo `crypto` do
// Node porque o middleware do Next.js roda no Edge Runtime por padrao, e o
// Edge Runtime nao tem o modulo `crypto` do Node - só o Web Crypto.

const SESSION_COOKIE = "agenda_session";
const THIRTY_DAYS_SECONDS = 30 * 24 * 60 * 60;

function base64UrlEncode(bytes) {
  let str = "";
  bytes.forEach((b) => (str += String.fromCharCode(b)));
  return btoa(str).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64UrlDecode(str) {
  const padded = str.replace(/-/g, "+").replace(/_/g, "/").padEnd(str.length + ((4 - (str.length % 4)) % 4), "=");
  const bin = atob(padded);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

async function getKey() {
  const secret = process.env.AUTH_SECRET;
  if (!secret) {
    throw new Error("AUTH_SECRET nao configurada. Defina essa variavel de ambiente (veja .env.example).");
  }
  return crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"]
  );
}

async function sign(data) {
  const key = await getKey();
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(data));
  return base64UrlEncode(new Uint8Array(sig));
}

// Cria o valor do cookie de sessao: payload em base64url + assinatura.
export async function createSessionToken(user) {
  const payload = JSON.stringify({ user, exp: Date.now() + THIRTY_DAYS_SECONDS * 1000 });
  const payloadB64 = base64UrlEncode(new TextEncoder().encode(payload));
  const signature = await sign(payloadB64);
  return `${payloadB64}.${signature}`;
}

// Verifica o token do cookie. Retorna o payload se valido, ou null se invalido/expirado.
export async function verifySessionToken(token) {
  if (!token || !token.includes(".")) return null;
  const [payloadB64, signature] = token.split(".");
  const expectedSignature = await sign(payloadB64);
  if (signature !== expectedSignature) return null;
  try {
    const payload = JSON.parse(new TextDecoder().decode(base64UrlDecode(payloadB64)));
    if (!payload.exp || Date.now() > payload.exp) return null;
    return payload;
  } catch {
    return null;
  }
}

export function checkCredentials(user, password) {
  return (
    user === process.env.AUTH_USER &&
    password === process.env.AUTH_PASSWORD &&
    !!process.env.AUTH_USER &&
    !!process.env.AUTH_PASSWORD
  );
}

export const SESSION_COOKIE_NAME = SESSION_COOKIE;
export const SESSION_MAX_AGE = THIRTY_DAYS_SECONDS;
