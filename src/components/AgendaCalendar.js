"use client";

import { useState, useMemo, useRef, useEffect, useCallback } from "react";
import { useRouter } from "next/navigation";
import { ChevronLeft, ChevronRight, Plus, X, Calendar as CalendarIcon, Settings, Send, Sparkles, LogOut, Lock, Pencil, Bell, BellOff } from "lucide-react";

const COLORS = {
  bg: "#EFF1EC",
  surface: "#FFFFFF",
  ink: "#1F2A24",
  inkSoft: "#5B6B62",
  border: "#DDE1D8",
};

const TYPES = {
  video: { label: "Vídeo", color: "#4B4376" },
  tarefa: { label: "Tarefa", color: "#C97B2E" },
  anotacao: { label: "Anotação", color: "#6F8F6A" },
  lembrete: { label: "Lembrete", color: "#A94D5D" },
};

const MONTH_NAMES = [
  "Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho",
  "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro",
];
const WEEKDAYS = ["D", "S", "T", "Q", "Q", "S", "S"];

function pad(n) {
  return String(n).padStart(2, "0");
}
function dateKey(y, m, d) {
  return `${y}-${pad(m + 1)}-${pad(d)}`;
}
function monthKey(y, m) {
  return `${y}-${pad(m + 1)}`;
}

const today = new Date();

const DEFAULT_CHAT_CONFIG = {
  model: "minimax/minimax-m3:free",
  apiKey: "",
  toolBuscar: true,
  toolCriar: true,
};

export default function AgendaCalendar() {
  const router = useRouter();

  const [viewYear, setViewYear] = useState(today.getFullYear());
  const [viewMonth, setViewMonth] = useState(today.getMonth());
  const [selected, setSelected] = useState(dateKey(today.getFullYear(), today.getMonth(), today.getDate()));

  // activities: map "AAAA-MM-DD" -> array de atividades (só do mês carregado)
  const [activities, setActivities] = useState({});
  const [loadingActivities, setLoadingActivities] = useState(false);
  const [loadError, setLoadError] = useState("");

  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState({ title: "", type: "tarefa", time: "", notify: true });
  const [formError, setFormError] = useState("");
  const [formBusy, setFormBusy] = useState(false);

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [chatConfig, setChatConfig] = useState(DEFAULT_CHAT_CONFIG);
  const [draftConfig, setDraftConfig] = useState(DEFAULT_CHAT_CONFIG);

  const [messages, setMessages] = useState([]);
  const [chatInput, setChatInput] = useState("");
  const [chatBusy, setChatBusy] = useState(false);
  const [chatError, setChatError] = useState("");
  const chatEndRef = useRef(null);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, chatBusy]);

  useEffect(() => {
    try {
      const saved = localStorage.getItem("agenda_chat_config");
      if (saved) {
        const parsed = JSON.parse(saved);
        setChatConfig((prev) => ({ ...prev, ...parsed }));
      }
    } catch {
      // ignore
    }
  }, []);

  // --- Carrega atividades do mês visível a partir da API real ---
  const loadMonth = useCallback(async (year, month) => {
    setLoadingActivities(true);
    setLoadError("");
    try {
      const res = await fetch(`/api/activities?month=${monthKey(year, month)}`);
      if (res.status === 401) {
        router.push("/login");
        return;
      }
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Falha ao carregar atividades.");
      const map = {};
      for (const a of data.activities) {
        const key = typeof a.date === "string" ? a.date.slice(0, 10) : a.date;
        if (!map[key]) map[key] = [];
        map[key].push({ id: a.id, title: a.title, type: a.type, time: a.time || "", notify: a.notify !== false });
      }
      setActivities(map);
    } catch (err) {
      setLoadError(err.message || "Falha ao carregar atividades.");
    } finally {
      setLoadingActivities(false);
    }
  }, [router]);

  useEffect(() => {
    loadMonth(viewYear, viewMonth);
  }, [viewYear, viewMonth, loadMonth]);

  const grid = useMemo(() => {
    const firstWeekday = new Date(viewYear, viewMonth, 1).getDay();
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const cells = [];
    for (let i = 0; i < firstWeekday; i++) cells.push(null);
    for (let d = 1; d <= daysInMonth; d++) cells.push(d);
    while (cells.length % 7 !== 0) cells.push(null);
    return cells;
  }, [viewYear, viewMonth]);

  function goMonth(delta) {
    let m = viewMonth + delta;
    let y = viewYear;
    if (m < 0) { m = 11; y -= 1; }
    if (m > 11) { m = 0; y += 1; }
    setViewMonth(m);
    setViewYear(y);
  }

  function goToday() {
    const now = new Date();
    setViewYear(now.getFullYear());
    setViewMonth(now.getMonth());
    setSelected(dateKey(now.getFullYear(), now.getMonth(), now.getDate()));
    cancelForm();
  }

  function selectDay(d) {
    if (!d) return;
    setSelected(dateKey(viewYear, viewMonth, d));
    cancelForm();
  }

  function cancelForm() {
    setFormOpen(false);
    setEditingId(null);
    setForm({ title: "", type: "tarefa", time: "", notify: true });
    setFormError("");
  }

  function startEditActivity(activity) {
    setEditingId(activity.id);
    setForm({ title: activity.title, type: activity.type, time: activity.time || "", notify: activity.notify !== false });
    setFormError("");
    setFormOpen(true);
  }

  async function toggleNotify(activity) {
    const newNotify = activity.notify === false ? true : false;
    // Atualização otimista na interface
    setActivities((prev) => {
      const list = (prev[selected] || []).map((a) =>
        a.id === activity.id ? { ...a, notify: newNotify } : a
      );
      return { ...prev, [selected]: list };
    });

    try {
      const res = await fetch(`/api/activities/${activity.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ notify: newNotify }),
      });
      if (!res.ok) throw new Error();
    } catch {
      // Reverter se falhar no servidor
      setActivities((prev) => {
        const list = (prev[selected] || []).map((a) =>
          a.id === activity.id ? { ...a, notify: activity.notify } : a
        );
        return { ...prev, [selected]: list };
      });
    }
  }

  async function saveActivity() {
    if (!form.title.trim() || formBusy) return;
    setFormError("");

    const now = new Date();
    const currentTodayKey = dateKey(now.getFullYear(), now.getMonth(), now.getDate());
    const currentHHMM = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;

    if (selected < currentTodayKey) {
      setFormError("Não é possível agendar atividades em datas passadas.");
      return;
    }
    if (selected === currentTodayKey && form.time && form.time.trim() < currentHHMM) {
      setFormError("Não é possível agendar atividades em horários passados.");
      return;
    }

    setFormBusy(true);
    try {
      if (editingId) {
        const res = await fetch(`/api/activities/${editingId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title: form.title.trim(),
            type: form.type,
            time: form.time.trim() || null,
            notify: form.notify,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Falha ao editar atividade.");
        const updated = data.activity;
        setActivities((prev) => {
          const list = (prev[selected] || []).map((a) =>
            a.id === editingId ? { id: updated.id, title: updated.title, type: updated.type, time: updated.time || "", notify: updated.notify !== false } : a
          );
          return { ...prev, [selected]: list };
        });
      } else {
        const res = await fetch("/api/activities", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            date: selected,
            title: form.title.trim(),
            type: form.type,
            time: form.time.trim() || undefined,
            notify: form.notify,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Falha ao criar atividade.");
        const a = data.activity;
        setActivities((prev) => {
          const list = prev[selected] ? [...prev[selected]] : [];
          list.push({ id: a.id, title: a.title, type: a.type, time: a.time || "", notify: a.notify !== false });
          return { ...prev, [selected]: list };
        });
      }
      cancelForm();
    } catch (err) {
      setFormError(err.message || "Falha ao salvar atividade.");
    } finally {
      setFormBusy(false);
    }
  }

  async function removeActivity(id) {
    const prevActivities = activities;
    setActivities((prev) => {
      const list = (prev[selected] || []).filter((a) => a.id !== id);
      return { ...prev, [selected]: list };
    });
    if (editingId === id) cancelForm();
    try {
      const res = await fetch(`/api/activities/${id}`, { method: "DELETE" });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || "Falha ao remover atividade.");
      }
    } catch (err) {
      setActivities(prevActivities);
      setLoadError(err.message || "Falha ao remover atividade.");
    }
  }

  const selectedDate = selected ? new Date(selected + "T00:00:00") : null;
  const selectedLabel = selectedDate
    ? selectedDate.toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" })
    : "";
  const selectedItems = (activities[selected] || []).slice().sort((a, b) => (a.time || "99").localeCompare(b.time || "99"));

  const nowForCheck = new Date();
  const todayKeyForCheck = dateKey(nowForCheck.getFullYear(), nowForCheck.getMonth(), nowForCheck.getDate());
  const isPastSelected = selected ? selected < todayKeyForCheck : false;

  function openSettings() {
    setDraftConfig(chatConfig);
    setSettingsOpen(true);
  }

  function saveSettings() {
    setChatConfig(draftConfig);
    try {
      localStorage.setItem("agenda_chat_config", JSON.stringify(draftConfig));
    } catch {
      // ignore
    }
    setSettingsOpen(false);
  }

  function activeToolNames() {
    const list = [];
    if (chatConfig.toolBuscar) list.push("buscar_atividades");
    if (chatConfig.toolCriar) list.push("criar_atividade", "desfazer_ultima_atividade", "editar_atividade", "deletar_atividade", "enviar_email_resumo");
    return list;
  }

  async function sendChat() {
    const text = chatInput.trim();
    if (!text || chatBusy) return;
    setChatError("");
    const userMsg = { role: "user", content: text };
    const nextMessages = [...messages, userMsg];
    setMessages(nextMessages);
    setChatInput("");
    setChatBusy(true);
    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messages: nextMessages,
          model: chatConfig.model,
          apiKey: chatConfig.apiKey,
          tools: activeToolNames(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Falha ao conversar com a IA.");
      setMessages((prev) => [...prev, { role: "assistant", content: data.content }]);
      // A IA pode ter criado/editado/deletado atividades via tool call — recarrega o mês pra refletir isso.
      loadMonth(viewYear, viewMonth);
    } catch (err) {
      setChatError(err.message || "Falha ao conectar com a API.");
    } finally {
      setChatBusy(false);
    }
  }

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  }

  return (
    <div className="min-h-screen p-3 sm:p-6 lg:p-8 font-sans" style={{ backgroundColor: COLORS.bg, color: COLORS.ink }}>
      <div className="mx-auto flex flex-col lg:flex-row gap-4 lg:gap-6 items-stretch w-full" style={{ maxWidth: 1040 }}>
        {/* Main calendar */}
        <div className="flex-1 rounded-lg p-4 sm:p-6 flex flex-col" style={{ backgroundColor: COLORS.surface, border: `1px solid ${COLORS.border}` }}>
          {/* Header */}
          <div className="flex flex-col sm:flex-row items-center justify-between gap-3 mb-4 sm:mb-6">
            <div className="flex items-center gap-3 self-start sm:self-auto">
              <CalendarIcon size={20} color={COLORS.inkSoft} />
              <span className="text-sm font-medium" style={{ color: COLORS.inkSoft }}>Agenda</span>
            </div>
            <div className="flex items-center gap-2 sm:gap-4">
              <button onClick={() => goMonth(-1)} className="rounded-full p-1.5 sm:p-2 hover:opacity-60" style={{ color: COLORS.ink }} aria-label="Mês anterior">
                <ChevronLeft size={20} />
              </button>
              <h1
                className="text-lg sm:text-2xl text-center"
                style={{ fontFamily: "'Petrona', serif", fontWeight: 600, minWidth: 160 }}
              >
                {MONTH_NAMES[viewMonth]} {viewYear}
              </h1>
              <button onClick={() => goMonth(1)} className="rounded-full p-1.5 sm:p-2 hover:opacity-60" style={{ color: COLORS.ink }} aria-label="Próximo mês">
                <ChevronRight size={20} />
              </button>
            </div>
            <div className="flex items-center gap-2 self-end sm:self-auto">
              <button
                onClick={goToday}
                className="text-xs sm:text-sm px-3 py-1.5 rounded-full"
                style={{ border: `1px solid ${COLORS.border}`, color: COLORS.inkSoft }}
              >
                Hoje
              </button>
              <button
                onClick={openSettings}
                className="rounded-full p-1.5 hover:opacity-60"
                style={{ border: `1px solid ${COLORS.border}`, color: COLORS.inkSoft }}
                aria-label="Configurações de IA"
              >
                <Settings size={16} />
              </button>
              <button
                onClick={handleLogout}
                className="rounded-full p-1.5 hover:opacity-60"
                style={{ border: `1px solid ${COLORS.border}`, color: COLORS.inkSoft }}
                aria-label="Sair"
                title="Sair"
              >
                <LogOut size={16} />
              </button>
            </div>
          </div>

          {loadError && (
            <p className="text-xs mb-3" style={{ color: TYPES.lembrete.color }}>{loadError}</p>
          )}

          {/* Weekday header */}
          <div className="grid grid-cols-7 mb-2">
            {WEEKDAYS.map((w, i) => (
              <div key={i} className="text-center text-xs font-medium py-2" style={{ color: COLORS.inkSoft, fontFamily: "'IBM Plex Mono', monospace" }}>
                {w}
              </div>
            ))}
          </div>

          {/* Day grid */}
          <div className="grid grid-cols-7 gap-1" style={{ opacity: loadingActivities ? 0.6 : 1 }}>
            {grid.map((d, i) => {
              if (!d) return <div key={i} />;
              const key = dateKey(viewYear, viewMonth, d);
              const isToday = key === todayKeyForCheck;
              const isPast = key < todayKeyForCheck;
              const isSelected = key === selected;
              const items = activities[key] || [];
              return (
                <button
                  key={i}
                  onClick={() => selectDay(d)}
                  className="text-left rounded-md p-1.5 sm:p-2 flex flex-col gap-1 transition-all overflow-hidden"
                  style={{
                    minHeight: "clamp(56px, 11vw, 78px)",
                    backgroundColor: isSelected ? "#E7E9E2" : isPast ? "#F4F5F2" : "transparent",
                    border: isToday ? `1px solid ${COLORS.ink}` : `1px solid transparent`,
                    opacity: isPast ? 0.65 : 1,
                  }}
                >
                  <div className="flex items-center justify-between w-full">
                    <span
                      className={`text-xs sm:text-sm ${isPast ? "line-through opacity-70" : ""}`}
                      style={{ fontFamily: "'IBM Plex Mono', monospace", fontWeight: 500, color: isToday ? COLORS.ink : COLORS.inkSoft }}
                    >
                      {pad(d)}
                    </span>
                    {isPast && <Lock size={11} style={{ color: COLORS.inkSoft, opacity: 0.5 }} />}
                  </div>
                  <div className="flex flex-col gap-0.5 min-w-0 w-full">
                    {items.slice(0, 2).map((a) => (
                      <div key={a.id} className="flex items-center gap-1 min-w-0">
                        <span style={{ width: 5, height: 5, borderRadius: 999, backgroundColor: TYPES[a.type].color, flexShrink: 0 }} />
                        <span className="text-[10px] sm:text-xs truncate" style={{ color: COLORS.ink }}>{a.title}</span>
                      </div>
                    ))}
                    {items.length > 2 && (
                      <span className="text-[10px] sm:text-xs" style={{ color: COLORS.inkSoft }}>+{items.length - 2} mais</span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Legend */}
          <div className="flex items-center gap-3 sm:gap-4 mt-auto pt-4 flex-wrap" style={{ borderTop: `1px solid ${COLORS.border}` }}>
            {Object.entries(TYPES).map(([key, t]) => (
              <div key={key} className="flex items-center gap-1.5">
                <span style={{ width: 6, height: 6, borderRadius: 999, backgroundColor: t.color }} />
                <span className="text-xs" style={{ color: COLORS.inkSoft }}>{t.label}</span>
              </div>
            ))}
            <div className="flex items-center gap-1.5 ml-auto">
              <Lock size={12} style={{ color: COLORS.inkSoft }} />
              <span className="text-xs" style={{ color: COLORS.inkSoft }}>Dia anterior (bloqueado)</span>
            </div>
          </div>
        </div>

        {/* Side panel: day details on top, AI chat filling the rest */}
        <div className="w-full lg:w-80 xl:w-96 rounded-lg flex flex-col" style={{ backgroundColor: COLORS.surface, border: `1px solid ${COLORS.border}`, overflow: "hidden" }}>
          {/* Day details block */}
          <div className="p-4 sm:p-5" style={{ borderBottom: `1px solid ${COLORS.border}` }}>
            {selected ? (
              <>
                <div className="flex items-center justify-between mb-1">
                  <h2 className="text-base font-semibold capitalize">{selectedLabel}</h2>
                  {isPastSelected && (
                    <span className="text-[11px] px-2 py-0.5 rounded-full flex items-center gap-1 font-medium" style={{ backgroundColor: "#F3F4F0", color: COLORS.inkSoft }}>
                      <Lock size={10} /> Passado
                    </span>
                  )}
                </div>
                <p className="text-xs mb-3 sm:mb-4" style={{ color: COLORS.inkSoft }}>{selectedItems.length} {selectedItems.length === 1 ? "atividade" : "atividades"}</p>

                <div className="flex flex-col gap-2 mb-4 max-h-48 overflow-y-auto pr-1">
                  {selectedItems.length === 0 && (
                    <p className="text-sm" style={{ color: COLORS.inkSoft }}>Nenhuma atividade neste dia.</p>
                  )}
                  {selectedItems.map((a) => (
                    <div key={a.id} className="flex items-start justify-between gap-2 p-2 rounded-md transition-colors" style={{ backgroundColor: COLORS.bg }}>
                      <div className="flex items-start gap-2 min-w-0">
                        <span style={{ width: 6, height: 6, borderRadius: 999, backgroundColor: TYPES[a.type].color, marginTop: 6, flexShrink: 0 }} />
                        <div className="min-w-0">
                          <p className="text-sm font-medium truncate">{a.title}</p>
                          <p className="text-xs" style={{ color: COLORS.inkSoft }}>{TYPES[a.type].label}{a.time ? ` · ${a.time}` : ""}</p>
                        </div>
                      </div>
                      <div className="flex items-center gap-1">
                        {!isPastSelected && (
                          <button
                            onClick={() => toggleNotify(a)}
                            aria-label={a.notify !== false ? "Silenciar e-mail" : "Ativar e-mail"}
                            title={a.notify !== false ? "Lembrete por e-mail ativado (clique para silenciar)" : "Lembrete por e-mail silenciado (clique para ativar)"}
                            style={{ color: a.notify !== false ? COLORS.inkSoft : "#A94D5D" }}
                            className="p-1 hover:opacity-75"
                          >
                            {a.notify !== false ? <Bell size={13} /> : <BellOff size={13} />}
                          </button>
                        )}
                        {!isPastSelected && (
                          <button onClick={() => startEditActivity(a)} aria-label="Editar" title="Editar atividade" style={{ color: COLORS.inkSoft }} className="p-1 hover:opacity-75">
                            <Pencil size={13} />
                          </button>
                        )}
                        <button onClick={() => removeActivity(a.id)} aria-label="Remover" title="Remover atividade" style={{ color: COLORS.inkSoft }} className="p-1 hover:opacity-75">
                          <X size={14} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                {isPastSelected ? (
                  <div className="flex items-center justify-center gap-1.5 p-2.5 rounded-md text-xs font-medium text-center" style={{ backgroundColor: "#F3F4F0", color: COLORS.inkSoft, border: `1px solid ${COLORS.border}` }}>
                    <Lock size={13} /> Dias anteriores estão bloqueados para novos agendamentos.
                  </div>
                ) : formOpen ? (
                  <div className="flex flex-col gap-2 p-3 rounded-md" style={{ backgroundColor: COLORS.bg }}>
                    <p className="text-xs font-semibold" style={{ color: COLORS.inkSoft }}>{editingId ? "Editar atividade" : "Nova atividade"}</p>
                    <input
                      autoFocus
                      value={form.title}
                      onChange={(e) => { setForm((f) => ({ ...f, title: e.target.value })); setFormError(""); }}
                      placeholder="Título da atividade"
                      className="text-sm px-3 py-2 rounded"
                      style={{ border: `1px solid ${COLORS.border}`, backgroundColor: COLORS.surface }}
                    />
                    <div className="flex gap-1 flex-wrap">
                      {Object.entries(TYPES).map(([key, t]) => (
                        <button
                          key={key}
                          type="button"
                          onClick={() => setForm((f) => ({ ...f, type: key }))}
                          className="text-xs px-2.5 py-1 rounded-full flex items-center gap-1 whitespace-nowrap min-h-[30px]"
                          style={{
                            border: form.type === key ? `1px solid ${t.color}` : `1px solid ${COLORS.border}`,
                            color: form.type === key ? t.color : COLORS.inkSoft,
                            backgroundColor: form.type === key ? `${t.color}10` : "transparent",
                          }}
                        >
                          <span style={{ width: 5, height: 5, borderRadius: 999, backgroundColor: t.color, flexShrink: 0 }} />
                          {t.label}
                        </button>
                      ))}
                    </div>
                    <input
                      type="time"
                      value={form.time}
                      onChange={(e) => { setForm((f) => ({ ...f, time: e.target.value })); setFormError(""); }}
                      placeholder="Horário (ex: 14:30)"
                      className="text-sm px-3 py-2 rounded"
                      style={{ border: `1px solid ${COLORS.border}`, backgroundColor: COLORS.surface }}
                    />
                    <label className="flex items-center gap-2 text-xs cursor-pointer select-none mt-1" style={{ color: COLORS.inkSoft }}>
                      <input
                        type="checkbox"
                        checked={form.notify !== false}
                        onChange={(e) => setForm((f) => ({ ...f, notify: e.target.checked }))}
                      />
                      <span>Lembrete por e-mail (no dia e 2 dias antes)</span>
                    </label>

                    {formError && (
                      <p className="text-xs font-medium" style={{ color: TYPES.lembrete.color }}>{formError}</p>
                    )}
                    <div className="flex gap-2 mt-1">
                      <button onClick={saveActivity} disabled={formBusy} className="text-sm px-3 py-2 rounded flex-1" style={{ backgroundColor: COLORS.ink, color: COLORS.surface, opacity: formBusy ? 0.6 : 1 }}>
                        {formBusy ? "Salvando..." : editingId ? "Salvar alterações" : "Adicionar"}
                      </button>
                      <button onClick={cancelForm} className="text-sm px-3 py-2 rounded" style={{ color: COLORS.inkSoft }}>
                        Cancelar
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    onClick={() => { setFormOpen(true); setEditingId(null); setForm({ title: "", type: "tarefa", time: "", notify: true }); setFormError(""); }}
                    className="flex items-center justify-center gap-1.5 text-sm py-2.5 rounded-md w-full font-medium"
                    style={{ border: `1px dashed ${COLORS.border}`, color: COLORS.inkSoft }}
                  >
                    <Plus size={16} /> Nova atividade
                  </button>
                )}
              </>
            ) : (
              <p className="text-sm" style={{ color: COLORS.inkSoft }}>Selecione um dia para ver ou adicionar atividades.</p>
            )}
          </div>

          {/* AI chat block: fills remaining height, own internal scroll */}
          <div className="flex flex-col p-4 flex-1 min-h-[280px]">
            <div className="flex items-center justify-between gap-2 mb-2">
              <div className="flex items-center gap-2">
                <Sparkles size={15} color={COLORS.inkSoft} />
                <span className="text-sm font-medium">Assistente</span>
              </div>
              <span
                className="text-xs px-2 py-0.5 rounded-full truncate"
                style={{ backgroundColor: COLORS.bg, color: COLORS.inkSoft, maxWidth: 150 }}
              >
                {chatConfig.model}
              </span>
            </div>

            <div className="flex flex-col gap-2 overflow-y-auto pr-1 flex-1 min-h-[120px] max-h-[260px] sm:max-h-[320px]">
              {messages.length === 0 && (
                <p className="text-xs sm:text-sm" style={{ color: COLORS.inkSoft }}>
                  Pergunte "o que tenho essa semana?", digite <b>/desfazer</b> ou peça "me envie o resumo da semana por e-mail".
                </p>
              )}
              {messages.map((m, i) => (
                <div key={i} className="flex" style={{ justifyContent: m.role === "user" ? "flex-end" : "flex-start" }}>
                  <div
                    className="text-xs sm:text-sm px-3 py-2 rounded-lg"
                    style={{
                      maxWidth: "85%",
                      backgroundColor: m.role === "user" ? COLORS.ink : COLORS.bg,
                      color: m.role === "user" ? COLORS.surface : COLORS.ink,
                    }}
                  >
                    {m.content}
                  </div>
                </div>
              ))}
              {chatBusy && <p className="text-xs" style={{ color: COLORS.inkSoft }}>Pensando…</p>}
              <div ref={chatEndRef} />
            </div>

            {chatError && <p className="text-xs mt-2" style={{ color: TYPES.lembrete.color }}>{chatError}</p>}

            <div className="flex gap-2 mt-3">
              <input
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") sendChat(); }}
                placeholder="Pergunte sobre sua agenda..."
                className="flex-1 text-sm px-3 py-2 rounded-md min-w-0"
                style={{ border: `1px solid ${COLORS.border}` }}
              />
              <button
                onClick={sendChat}
                disabled={chatBusy}
                className="px-3 py-2 rounded-md flex items-center justify-center text-sm"
                style={{ backgroundColor: COLORS.ink, color: COLORS.surface, opacity: chatBusy ? 0.6 : 1, flexShrink: 0 }}
              >
                <Send size={14} />
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Settings modal */}
      {settingsOpen && (
        <div
          className="flex items-center justify-center p-4"
          style={{ position: "fixed", inset: 0, backgroundColor: "rgba(31,42,36,0.35)", zIndex: 50 }}
          onClick={() => setSettingsOpen(false)}
        >
          <div
            className="rounded-lg p-5 sm:p-6 flex flex-col gap-3 w-full max-w-md max-h-[90vh] overflow-y-auto"
            style={{ backgroundColor: COLORS.surface, border: `1px solid ${COLORS.border}` }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold">Configurações de IA</h3>
              <button onClick={() => setSettingsOpen(false)} aria-label="Fechar" style={{ color: COLORS.inkSoft }}>
                <X size={16} />
              </button>
            </div>

            <label className="text-xs" style={{ color: COLORS.inkSoft }}>Modelo</label>
            <input
              value={draftConfig.model}
              onChange={(e) => setDraftConfig((c) => ({ ...c, model: e.target.value }))}
              placeholder="ex: minimax/minimax-m3:free"
              className="text-sm px-3 py-2 rounded"
              style={{ border: `1px solid ${COLORS.border}` }}
            />
            <p className="text-xs" style={{ color: COLORS.inkSoft }}>
              No OpenRouter, modelos com sufixo ":free" não cobram por uso. Ex: minimax/minimax-m3:free
            </p>

            <label className="text-xs mt-1" style={{ color: COLORS.inkSoft }}>API Key do OpenRouter (Opcional)</label>
            <input
              type="password"
              value={draftConfig.apiKey || ""}
              onChange={(e) => setDraftConfig((c) => ({ ...c, apiKey: e.target.value }))}
              placeholder="sk-or-v1-..."
              className="text-sm px-3 py-2 rounded"
              style={{ border: `1px solid ${COLORS.border}` }}
            />
            <p className="text-xs" style={{ color: COLORS.inkSoft }}>
              Se preenchida, substitui a chave configurada no servidor (.env).
            </p>

            <div className="flex flex-col gap-1 mt-1">
              <span className="text-xs" style={{ color: COLORS.inkSoft }}>Ferramentas determinísticas</span>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={draftConfig.toolBuscar}
                  onChange={(e) => setDraftConfig((c) => ({ ...c, toolBuscar: e.target.checked }))}
                />
                Permitir buscar atividades na agenda
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={draftConfig.toolCriar}
                  onChange={(e) => setDraftConfig((c) => ({ ...c, toolCriar: e.target.checked }))}
                />
                Permitir criar, editar, desfazer e enviar e-mails de atividades
              </label>
            </div>

            <div className="flex gap-2 mt-2">
              <button onClick={saveSettings} className="text-sm px-3 py-2 rounded flex-1" style={{ backgroundColor: COLORS.ink, color: COLORS.surface }}>
                Salvar
              </button>
              <button onClick={() => setSettingsOpen(false)} className="text-sm px-3 py-2 rounded" style={{ color: COLORS.inkSoft }}>
                Cancelar
              </button>
            </div>
            <p className="text-xs mt-1" style={{ color: COLORS.inkSoft }}>
              A chave da API do provedor de IA fica só no servidor (variável de ambiente OPENROUTER_API_KEY), nunca é enviada ao navegador.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
