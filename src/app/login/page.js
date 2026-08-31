"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

const COLORS = {
  bg: "#EFF1EC",
  surface: "#FFFFFF",
  ink: "#1F2A24",
  inkSoft: "#5B6B62",
  border: "#DDE1D8",
};

export default function LoginPage() {
  const router = useRouter();
  const [user, setUser] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    if (busy) return;
    setError("");
    setBusy(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ user, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Falha no login.");
        return;
      }
      router.push("/");
      router.refresh();
    } catch {
      setError("Falha ao conectar com o servidor.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="flex items-center justify-center"
      style={{ minHeight: "100vh", backgroundColor: COLORS.bg, fontFamily: "'Inter', sans-serif" }}
    >
      <form
        onSubmit={handleSubmit}
        className="flex flex-col gap-3 rounded-lg p-8"
        style={{ width: 340, backgroundColor: COLORS.surface, border: `1px solid ${COLORS.border}` }}
      >
        <h1
          className="text-2xl mb-2"
          style={{ fontFamily: "'Petrona', serif", fontWeight: 600, color: COLORS.ink }}
        >
          Agenda
        </h1>

        <label className="text-xs" style={{ color: COLORS.inkSoft }}>Usuario</label>
        <input
          autoFocus
          value={user}
          onChange={(e) => setUser(e.target.value)}
          className="text-sm px-3 py-2 rounded-md"
          style={{ border: `1px solid ${COLORS.border}` }}
        />

        <label className="text-xs" style={{ color: COLORS.inkSoft }}>Senha</label>
        <input
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="text-sm px-3 py-2 rounded-md"
          style={{ border: `1px solid ${COLORS.border}` }}
        />

        {error && (
          <p className="text-xs" style={{ color: "#A94D5D" }}>{error}</p>
        )}

        <button
          type="submit"
          disabled={busy}
          className="text-sm px-3 py-2 rounded-md mt-2"
          style={{ backgroundColor: COLORS.ink, color: COLORS.surface, opacity: busy ? 0.6 : 1 }}
        >
          {busy ? "Entrando..." : "Entrar"}
        </button>
      </form>
    </div>
  );
}
