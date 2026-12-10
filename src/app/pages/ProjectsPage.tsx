import { useState, useEffect, useCallback, useRef, useMemo } from "react";
import { useNavigate, useLocation } from "react-router";
import {
  FolderOpen, MapPin, Plus, Search, X, ArrowLeft,
  Users, ChevronDown, Loader2, Wallet, UploadCloud,
  RotateCcw, AlertCircle, RefreshCw, Edit2, Trash2,
  UserPlus, TrendingUp, History, CircleDollarSign, UserCircle2, CheckCircle2,
  FileText, Download, Eye, FileDown, FileSpreadsheet, List, ArrowRightLeft,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import {
  projectsApi, plotsApi, plotPaymentsApi, shareholdersApi, clientsApi,
  profitDistributionsApi, investorsApi, projectInvestmentsApi, plotCoOwnersApi,
  logActivity,
  type Project, type Plot, type PlotPayment, type Shareholder, type Client,
  type PlotAssignPayload, type ProfitDistribution, type PlotCoOwner,
} from "@/lib/api";
import { MemberLink, PlotLink, ProjectLink } from "@/app/components/EntityLinks";
import { fmtKES, fmtKESFull, fmtDateTime } from "@/app/shared";
import { getPaymentSettings } from "@/lib/mpesa";
import { getEnabledPaymentMethodKeys } from "@/lib/settingsApi";
import { sendSms, smsTemplates, SMS_TRIGGERS } from "@/lib/sms";
import { downloadPlotPaymentHistoryPdf } from "@/lib/pdf";
import { downloadExcel } from "@/lib/excel";
import { getCompanyDetails } from "@/lib/company";

// ─── Shared Confirm Modal ────────────────────────────────────────────────────

function ConfirmModal({ title, message, confirmLabel = "Delete", onConfirm, onCancel, busy = false }: {
  title: string;
  message: React.ReactNode;
  confirmLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
  busy?: boolean;
}) {
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4" style={{ background: "rgba(0,0,0,0.5)" }}>
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-xs overflow-hidden">
        <div className="px-5 py-4 border-b" style={{ background: "#fef2f2", borderColor: "#fecaca" }}>
          <p className="font-bold text-sm" style={{ color: "#b91c1c" }}>{title}</p>
        </div>
        <div className="p-5 space-y-4">
          <p className="text-sm text-gray-600">{message}</p>
          <div className="flex gap-2">
            <button onClick={onCancel} disabled={busy}
              className="flex-1 py-2.5 rounded-xl border text-sm font-semibold text-gray-500 hover:bg-gray-50 disabled:opacity-50"
              style={{ borderColor: "var(--border)" }}>Cancel</button>
            <button onClick={onConfirm} disabled={busy}
              className="flex-1 py-2.5 rounded-xl font-bold text-white flex items-center justify-center gap-1.5 disabled:opacity-50"
              style={{ background: "#ef4444" }}>
              {busy ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}
              {confirmLabel}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

// ─── Assign Plot Modal ────────────────────────────────────────────────────────

// ─── Add Co-Owner Modal ───────────────────────────────────────────────────────

function AddCoOwnerModal({ plot, shareholders, clients, existingCoOwners, onClose, onDone }: {
  plot: Plot;
  shareholders: Shareholder[];
  clients: Client[];
  existingCoOwners: PlotCoOwner[];
  onClose: () => void;
  onDone: () => void;
}) {
  const [memberType, setMemberType] = useState<"shareholder" | "client">("shareholder");
  const [memberId, setMemberId] = useState<number | "">("");
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState<number | null>(null);
  const [confirmRemove, setConfirmRemove] = useState<PlotCoOwner | null>(null);
  const [err, setErr] = useState("");
  const list = memberType === "shareholder" ? shareholders : clients;

  const add = async () => {
    if (!memberId) { setErr("Select a member."); return; }
    setSaving(true); setErr("");
    try {
      await plotCoOwnersApi.add(plot.id, memberId as number, memberType);
      logActivity({ category: "plot", action: "update", description: `Co-owner added to plot ${plot.plot_number}`, meta: { plot_id: plot.id } });
      setMemberId("");
      onDone();
    } catch (e: any) { setErr(e.message); }
    finally { setSaving(false); }
  };

  const remove = async (co: PlotCoOwner) => {
    setRemoving(co.id);
    try {
      await plotCoOwnersApi.remove(co.id);
      logActivity({ category: "plot", action: "update", description: `Co-owner removed from plot`, meta: { co_owner_id: co.id } });
      onDone();
    }
    catch { /* ignore */ }
    finally { setRemoving(null); }
  };

  const memberName = (co: PlotCoOwner) => {
    if (co.member_type === "shareholder") {
      const s = shareholders.find((x) => x.id === co.member_id);
      return s ? { num: `EW#${s.member_number}`, name: s.name } : { num: `#${co.member_id}`, name: "Unknown" };
    }
    const c = clients.find((x) => x.id === co.member_id);
    return c ? { num: c.member_number ?? `#${co.member_id}`, name: c.name } : { num: `#${co.member_id}`, name: "Unknown" };
  };

  return (
    <>
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b" style={{ borderColor: "var(--border)" }}>
          <div>
            <h2 className="font-bold text-base" style={{ color: "#1a202c" }}>Co-Owners — {plot.plot_number}</h2>
            <p className="text-xs text-gray-400">Add or remove co-owners for this plot</p>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-gray-100"><X size={16} /></button>
        </div>
        <div className="p-6 space-y-4 overflow-y-auto max-h-[70vh]">
          {/* Existing co-owners */}
          {existingCoOwners.length > 0 && (
            <div className="space-y-2">
              <p className="text-xs font-bold text-gray-500 uppercase tracking-wider">Current Co-Owners</p>
              {existingCoOwners.map((co) => {
                const m = memberName(co);
                return (
                  <div key={co.id} className="flex items-center gap-3 border rounded-xl px-3 py-2.5" style={{ borderColor: "var(--border)" }}>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-[10px] font-bold text-indigo-500">#{m.num}</span>
                        <span className="text-sm font-semibold truncate" style={{ color: "#1a202c" }}>{m.name}</span>
                      </div>
                      <span className="text-[10px] px-1.5 py-0.5 rounded-full font-semibold"
                        style={{ background: co.member_type === "shareholder" ? "#eff6ff" : "#fef3c7", color: co.member_type === "shareholder" ? "#2563eb" : "#d97706" }}>
                        {co.member_type === "shareholder" ? "Shareholder" : "Client"}
                      </span>
                    </div>
                    <button onClick={() => setConfirmRemove(co)} disabled={removing === co.id}
                      className="text-red-400 hover:text-red-600 p-1 rounded-lg hover:bg-red-50 transition-colors disabled:opacity-50">
                      {removing === co.id ? <Loader2 size={13} className="animate-spin" /> : <Trash2 size={13} />}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
          {/* Add new */}
          <div className="space-y-3">
            <p className="text-xs font-bold text-gray-500 uppercase tracking-wider">Add Co-Owner</p>
            <div className="grid grid-cols-2 gap-2">
              {(["shareholder", "client"] as const).map((t) => (
                <button key={t} onClick={() => { setMemberType(t); setMemberId(""); }}
                  className="py-2.5 rounded-xl text-sm font-semibold border-2 transition-all"
                  style={memberType === t ? { borderColor: "#1e2d4a", color: "#1e2d4a", background: "#f0f4ff" } : { borderColor: "#e2e8f0", color: "#64748b" }}>
                  {t === "shareholder" ? "Shareholder" : "Client"}
                </button>
              ))}
            </div>
            <select value={memberId} onChange={(e) => setMemberId(e.target.value ? parseInt(e.target.value) : "")}
              className="w-full border rounded-xl px-3 py-2.5 text-sm focus:outline-none"
              style={{ borderColor: "var(--border)" }}>
              <option value="">Choose member…</option>
              {list.map((m) => (
                <option key={m.id} value={m.id}>
                  {memberType === "shareholder" ? `EW#${(m as Shareholder).member_number}` : (m as Client).member_number} — {m.name}
                </option>
              ))}
            </select>
            {err && <p className="text-xs text-red-500">{err}</p>}
            <button onClick={add} disabled={saving || !memberId}
              className="w-full py-2.5 rounded-xl text-sm font-bold text-white disabled:opacity-60"
              style={{ background: "#1e2d4a" }}>
              {saving ? "Adding…" : "Add Co-Owner"}
            </button>
          </div>
        </div>
      </div>
    </div>
    {confirmRemove && (
      <ConfirmModal
        title="Remove Co-Owner"
        message={<>Remove <strong>{memberName(confirmRemove).name}</strong> as a co-owner of plot <strong>{plot.plot_number}</strong>?</>}
        confirmLabel="Remove"
        busy={removing === confirmRemove.id}
        onCancel={() => setConfirmRemove(null)}
        onConfirm={() => { remove(confirmRemove); setConfirmRemove(null); }}
      />
    )}
    </>
  );
}

// ─── Plot terms: assigning date, monthly deadline, duration, contract expiry ──
const daysIn = (y: number, m0: number) => new Date(y, m0 + 1, 0).getDate();
export const ordinalDay = (n: number) => {
  const v = n % 100;
  return `${n}${v >= 11 && v <= 13 ? "th" : n % 10 === 1 ? "st" : n % 10 === 2 ? "nd" : n % 10 === 3 ? "rd" : "th"}`;
};
/** Today in Kenya time, YYYY-MM-DD. */
const todayKE = () => new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Nairobi" });
/**
 * The plots table stores the deadline as a date; only its DAY is used (every month).
 * Store it in the first month, from the assigning date on, that has that day —
 * so a 30th/31st deadline is never silently turned into the 28th.
 */
function deadlineDateFor(day: number, fromDate: string): string {
  const [y0, m0] = (fromDate || todayKE()).split("-").map(Number);
  for (let k = 0; k < 12; k++) {
    const d = new Date(y0, m0 - 1 + k, 1);
    if (day <= daysIn(d.getFullYear(), d.getMonth())) {
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    }
  }
  return fromDate;
}
/** Add whole months to a YYYY-MM-DD date (clamped to the month's last day). */
export function addMonthsISO(date: string, months: number): string {
  const [y, m, d] = date.split("-").map(Number);
  const t = new Date(y, m - 1 + months, 1);
  const day = Math.min(d, daysIn(t.getFullYear(), t.getMonth()));
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}
const fmtDMY = (iso: string) => iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : "";

function PlotTermsFields({ assignedAt, setAssignedAt, deadlineDay, setDeadlineDay, duration, setDuration, expiryOverride, setExpiryOverride, allowEmpty = false }: {
  assignedAt: string; setAssignedAt: (v: string) => void;
  /** Contract expiry typed by the user (any day); "" = assigning date + duration. */
  expiryOverride: string; setExpiryOverride: (v: string) => void;
  deadlineDay: number | ""; setDeadlineDay: (v: number | "") => void;
  duration: number | ""; setDuration: (v: number | "") => void;
  allowEmpty?: boolean;
}) {
  const field = "w-full mt-1 border rounded-xl px-3 py-2.5 text-sm focus:outline-none";
  const expiry = expiryOverride || (assignedAt && duration ? addMonthsISO(assignedAt, Number(duration)) : "");
  // The monthly deadline follows the assigning date's day until the user picks a
  // different day. An existing deadline that already differs counts as picked.
  const dayOf = (iso: string) => (iso ? Number(iso.slice(8, 10)) : "");
  const [deadlineTouched, setDeadlineTouched] = useState(
    () => deadlineDay !== "" && (!assignedAt || deadlineDay !== dayOf(assignedAt)),
  );
  const changeAssignedAt = (v: string) => {
    setAssignedAt(v);
    setExpiryOverride("");
    if (!deadlineTouched && v) setDeadlineDay(dayOf(v));
  };
  return (
    <div className="grid grid-cols-2 gap-3">
      <div>
        <label className="text-xs font-semibold text-gray-900">Assigning Date</label>
        <input type="date" value={assignedAt} max={todayKE()} onChange={(e) => changeAssignedAt(e.target.value)} className={field} style={{ borderColor: "var(--border)" }} />
      </div>
      <div>
        <label className="text-xs font-semibold text-gray-900">Monthly Deadline</label>
        <select value={deadlineDay} onChange={(e) => { setDeadlineTouched(true); setDeadlineDay(e.target.value ? Number(e.target.value) : ""); }} className={field} style={{ borderColor: "var(--border)" }}>
          {allowEmpty && <option value="">Not set</option>}
          {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => <option key={d} value={d}>{ordinalDay(d)} of every month</option>)}
        </select>
      </div>
      <div>
        <label className="text-xs font-semibold text-gray-900">Payment Duration (months)</label>
        <input type="number" min={1} value={duration} onChange={(e) => { setExpiryOverride(""); setDuration(e.target.value ? Math.max(1, parseInt(e.target.value) || 1) : ""); }}
          placeholder="e.g. 12" className={field} style={{ borderColor: "var(--border)" }} />
      </div>
      <div>
        <label className="text-xs font-semibold text-gray-900">Contract Expiry</label>
        {/* Editable: picking an expiry sets the duration to the whole months between
            the assigning date and the expiry (and changing the duration moves the expiry). */}
        <input type="date" value={expiry} disabled={!assignedAt} min={assignedAt || undefined}
          title={assignedAt ? "Assigning Date + Payment Duration" : "Set the assigning date first"}
          onChange={(e) => {
            const v = e.target.value;
            if (!assignedAt || !/^\d{4}-\d{2}-\d{2}$/.test(v)) { if (!v) { setExpiryOverride(""); setDuration(""); } return; }
            setExpiryOverride(v);
            const [y1, m1, d1] = assignedAt.split("-").map(Number);
            const [y2, m2, d2] = v.split("-").map(Number);
            const months = Math.round((y2 - y1) * 12 + (m2 - m1) + (d2 - d1) / 30);
            setDuration(Math.max(1, months));
          }}
          className={`${field} text-gray-900 disabled:bg-gray-50 disabled:text-gray-400`} style={{ borderColor: "var(--border)" }} />
      </div>
      <p className="col-span-2 text-xs text-gray-900 -mt-1">
        Repayments start the month after the assigning date and are due on this day every month.
        {" "}Change the duration or the contract expiry. The other updates automatically (duration in whole months).
        {!deadlineTouched && " The deadline follows the assigning date's day unless you change it."}
        {typeof deadlineDay === "number" && deadlineDay > 28 && ` In shorter months the deadline moves to the month's last day (e.g. 28th Feb${deadlineDay === 31 ? ", 30th Apr" : ""}).`}
      </p>
    </div>
  );
}

function AssignPlotModal({
  plot, projectName, shareholders, clients, onClose, onSave, onUnassign,
}: {
  plot: Plot; projectName: string;
  shareholders: Shareholder[]; clients: Client[];
  onClose: () => void; onSave: (plotId: number, p: PlotAssignPayload) => Promise<void>;
  onUnassign: (plotId: number) => Promise<void>;
}) {
  const isAssigned = plot.status === "assigned" && !!plot.assigned_to_id;
  const [assignTo, setAssignTo] = useState<"shareholder" | "client">(plot.assigned_to_type ?? "shareholder");
  const [memberId, setMemberId] = useState<number | "">(plot.assigned_to_id ?? "");
  const [payMode, setPayMode] = useState<"cash" | "installment">(plot.payment_mode ?? "cash");
  const [duration, setDuration] = useState<number | "">(plot.loan_duration_months ?? 12);
  const [intType, setIntType] = useState<"fixed" | "percentage">(plot.interest_type ?? "fixed");
  const [intAmount, setIntAmount] = useState(plot.interest_amount != null ? String(plot.interest_amount) : "");
  const [minMonthlyPayment, setMinMonthlyPayment] = useState(plot.min_monthly_payment != null ? String(plot.min_monthly_payment) : "");
  const [plotPrice, setPlotPrice] = useState(String(plot.price ?? 0));
  const todayStr = new Date().toISOString().split("T")[0];
  const [assignedAt, setAssignedAt] = useState(plot.assigned_at ?? todayKE());
  const [expiryOverride, setExpiryOverride] = useState(String(plot.contract_expiry ?? "").slice(0, 10));
  const expiryValue = expiryOverride || (assignedAt && duration ? addMonthsISO(assignedAt, Number(duration)) : "");
  const [deadlineDay, setDeadlineDay] = useState<number | "">(plot.deadline ? Number(plot.deadline.slice(8, 10)) : Number(todayKE().slice(8, 10)));
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");
  const list = assignTo === "shareholder" ? shareholders : clients;

  const submit = async () => {
    if (!memberId) { setErr("Please select a member."); return; }
    if (!duration) { setErr("Enter the payment duration in months."); return; }
    if (!deadlineDay) { setErr("Choose the monthly deadline."); return; }
    const minimum = parseFloat(minMonthlyPayment);
    if (!Number.isFinite(minimum) || minimum <= 0) { setErr("Minimum payment per month must be greater than zero."); return; }
    const price = parseFloat(plotPrice);
    if (!Number.isFinite(price) || price <= 0) { setErr("Plot price must be greater than zero."); return; }
    setSaving(true); setErr("");
    try {
      await onSave(plot.id, {
        assigned_to_id: memberId as number,
        assigned_to_type: assignTo,
        payment_mode: payMode,
        loan_duration_months: Number(duration),
        interest_type: payMode === "installment" ? intType : undefined,
        interest_amount: payMode === "installment" && intAmount ? parseFloat(intAmount) : undefined,
        min_monthly_payment: minimum,
        deadline: deadlineDateFor(Number(deadlineDay), assignedAt || todayKE()),
        assigned_at: assignedAt || todayKE(),
        contract_expiry: expiryValue,
        price,
      });
      onClose();
    } catch (e: any) { setErr(e.message); }
    finally { setSaving(false); }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b" style={{ borderColor: "var(--border)" }}>
          <div>
            <h2 className="font-bold text-base" style={{ color: "#1a202c" }}>{isAssigned ? "Edit Plot Assignment" : "Assign Plot"}</h2>
            <p className="text-xs text-gray-400">{isAssigned ? "Reassign the owner or update payment terms" : "Configure ownership and payment terms"}</p>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-gray-100"><X size={16} /></button>
        </div>
        <div className="p-6 space-y-4 overflow-y-auto max-h-[70vh]">
          <div>
            <p className="text-xs font-semibold text-gray-900 mb-2">Select Plot</p>
            <div className="border rounded-xl px-3 py-2.5 text-sm bg-gray-50" style={{ borderColor: "var(--border)" }}>
              {plot.plot_number} · {projectName}
            </div>
          </div>
          <div>
            <label className="text-xs font-semibold text-gray-900">Plot Price (KES)</label>
            <input type="number" min={1} value={plotPrice} onChange={(e) => setPlotPrice(e.target.value)}
              className="w-full mt-1 border rounded-xl px-3 py-2.5 text-sm focus:outline-none"
              style={{ borderColor: "var(--border)" }} />
            <p className="text-xs text-gray-900 mt-0.5">Updates the price everywhere this plot is displayed.</p>
          </div>
          <div>
            <p className="text-xs font-semibold text-gray-900 mb-2">Assign To</p>
            <div className="grid grid-cols-2 gap-2">
              {(["shareholder", "client"] as const).map((t) => (
                <button key={t} onClick={() => { setAssignTo(t); setMemberId(""); }}
                  className="py-2.5 rounded-xl text-sm font-semibold border-2 transition-all"
                  style={assignTo === t ? { borderColor: "#1e2d4a", color: "#1e2d4a", background: "#f0f4ff" } : { borderColor: "#e2e8f0", color: "#64748b" }}>
                  {t === "shareholder" ? `Shareholders (${shareholders.length})` : `Clients (${clients.length})`}
                </button>
              ))}
            </div>
          </div>
          <div>
            <p className="text-xs font-semibold text-gray-900 mb-2">Select Member</p>
            <select value={memberId} onChange={(e) => setMemberId(e.target.value ? parseInt(e.target.value) : "")}
              className="w-full border rounded-xl px-3 py-2.5 text-sm focus:outline-none"
              style={{ borderColor: "var(--border)" }}>
              <option value="">Choose a member…</option>
              {list.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name} — {assignTo === "shareholder" ? `EW#${(m as Shareholder).member_number}` : (m as Client).member_number}
                </option>
              ))}
            </select>
          </div>
          <div>
            <p className="text-xs font-semibold text-gray-900 mb-2">Payment Mode</p>
            <div className="grid grid-cols-2 gap-2">
              {(["cash", "installment"] as const).map((m) => (
                <button key={m} onClick={() => setPayMode(m)}
                  className="py-2.5 rounded-xl text-sm font-semibold border-2 transition-all"
                  style={payMode === m ? { borderColor: "#1e2d4a", color: "#1e2d4a", background: "#f0f4ff" } : { borderColor: "#e2e8f0", color: "#64748b" }}>
                  {m === "installment" ? "Instalments" : "Cash"}
                </button>
              ))}
            </div>
          </div>
          {payMode === "installment" && (
            <>
              <div>
                <p className="text-xs font-semibold text-gray-900 mb-2">Interest Type</p>
                <div className="grid grid-cols-2 gap-2">
                  {(["fixed", "percentage"] as const).map((t) => (
                    <button key={t} onClick={() => setIntType(t)}
                      className="py-2 rounded-xl text-xs font-semibold border-2 transition-all"
                      style={intType === t ? { borderColor: "#1e2d4a", color: "#1e2d4a", background: "#f0f4ff" } : { borderColor: "#e2e8f0", color: "#64748b" }}>
                      {t === "fixed" ? "Fixed Amount (KES)" : "Percentage (%)"}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label className="text-xs font-semibold text-gray-900">
                  {intType === "fixed" ? "Interest Amount (KES)" : "Interest Rate (%)"}
                </label>
                <input type="number" value={intAmount} onChange={(e) => setIntAmount(e.target.value)}
                  placeholder={intType === "fixed" ? "e.g. 60000" : "e.g. 10"}
                  className="w-full mt-1 border rounded-xl px-3 py-2.5 text-sm focus:outline-none"
                  style={{ borderColor: "var(--border)" }} />
              </div>
            </>
          )}
          <div>
            <label className="text-xs font-semibold text-gray-900">Minimum Payment Per Month (KES) <span className="text-red-500">*</span></label>
            <input type="number" min={1} value={minMonthlyPayment} onChange={(e) => setMinMonthlyPayment(e.target.value)}
              placeholder="e.g. 10000"
              className="w-full mt-1 border rounded-xl px-3 py-2.5 text-sm focus:outline-none"
              style={{ borderColor: "var(--border)" }} />
            <p className="text-xs text-gray-900 mt-0.5">The member must pay this amount or more before the monthly deadline.</p>
          </div>
          <PlotTermsFields assignedAt={assignedAt} setAssignedAt={setAssignedAt}
            deadlineDay={deadlineDay} setDeadlineDay={setDeadlineDay} duration={duration} setDuration={setDuration}
            expiryOverride={expiryOverride} setExpiryOverride={setExpiryOverride} />
          {err && <p className="text-xs text-red-500">{err}</p>}
        </div>
        <div className="px-6 py-4 border-t flex gap-2" style={{ borderColor: "var(--border)" }}>
          {isAssigned && (
            <button onClick={async () => {
              if (!window.confirm(`Unassign ${plot.plot_number}? Payment records will be kept.`)) return;
              setSaving(true); setErr("");
              try { await onUnassign(plot.id); onClose(); } catch (e: any) { setErr(e.message); } finally { setSaving(false); }
            }} disabled={saving}
              className="flex-1 py-3 rounded-xl text-sm font-bold border border-red-200 text-red-600 bg-red-50 disabled:opacity-60">
              Unassign Plot
            </button>
          )}
          <button onClick={submit} disabled={saving}
            className="flex-1 py-3 rounded-xl text-sm font-bold text-white disabled:opacity-60"
            style={{ background: "#1e2d4a" }}>
            {saving ? "Saving…" : isAssigned ? "Save Changes" : "Assign Plot"}
          </button>
        </div>
      </div>
    </div>
  );
}

function TransferPlotModal({ plot, shareholders, clients, onClose, onSave }: {
  plot: Plot;
  shareholders: Shareholder[];
  clients: Client[];
  onClose: () => void;
  onSave: (memberId: number, memberType: "shareholder" | "client") => Promise<void>;
}) {
  const [memberType, setMemberType] = useState<"shareholder" | "client">(plot.assigned_to_type ?? "shareholder");
  const [memberId, setMemberId] = useState<number | "">("");
  const [confirmed, setConfirmed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");
  const members = memberType === "shareholder" ? shareholders : clients;
  const currentOwner = plot.assigned_to_type === "client"
    ? clients.find((member) => member.id === plot.assigned_to_id)?.name
    : shareholders.find((member) => member.id === plot.assigned_to_id)?.name;

  const submit = async () => {
    if (!memberId) { setErr("Select the new owner."); return; }
    if (memberType === plot.assigned_to_type && memberId === plot.assigned_to_id) {
      setErr("Choose a different owner."); return;
    }
    if (!confirmed) { setErr("Confirm that the payment balance will transfer with the plot."); return; }
    setSaving(true); setErr("");
    try { await onSave(memberId, memberType); onClose(); }
    catch (e: any) { setErr(e.message ?? "Could not transfer plot."); }
    finally { setSaving(false); }
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/40">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b" style={{ borderColor: "var(--border)" }}>
          <div>
            <h2 className="font-bold text-base" style={{ color: "#1a202c" }}>Transfer Plot {plot.plot_number}</h2>
            <p className="text-xs text-gray-500">Change the primary owner</p>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-gray-100" aria-label="Close"><X size={16} /></button>
        </div>
        <div className="p-5 space-y-4">
          <div className="rounded-lg border px-3 py-2.5 text-sm" style={{ background: "#f8fafc", borderColor: "var(--border)" }}>
            <span className="text-gray-500">Current owner</span>
            <p className="font-semibold text-gray-900">{currentOwner ?? "Unknown member"} <span className="font-normal text-gray-500">({plot.assigned_to_type})</span></p>
          </div>
          <div>
            <p className="text-xs font-semibold text-gray-900 mb-2">New owner type</p>
            <div className="grid grid-cols-2 gap-2">
              {(["shareholder", "client"] as const).map((type) => (
                <button key={type} type="button" onClick={() => { setMemberType(type); setMemberId(""); setErr(""); }}
                  className="py-2 rounded-lg text-sm font-semibold border"
                  style={memberType === type ? { borderColor: "#4f46e5", color: "#4338ca", background: "#eef2ff" } : { borderColor: "#e2e8f0", color: "#64748b" }}>
                  {type === "shareholder" ? "Shareholder" : "Client"}
                </button>
              ))}
            </div>
          </div>
          <div>
            <label htmlFor="transfer-plot-member" className="text-xs font-semibold text-gray-900">New owner</label>
            <select id="transfer-plot-member" value={memberId} onChange={(e) => { setMemberId(e.target.value ? Number(e.target.value) : ""); setErr(""); }}
              className="w-full mt-1 border rounded-lg px-3 py-2.5 text-sm" style={{ borderColor: "var(--border)" }}>
              <option value="">Choose a {memberType}…</option>
              {members.map((member) => (
                <option key={member.id} value={member.id}>
                  {member.name} — {memberType === "shareholder" ? `EW#${(member as Shareholder).member_number}` : (member as Client).member_number}
                </option>
              ))}
            </select>
          </div>
          <div className="rounded-lg border p-3 text-xs leading-relaxed" style={{ background: "#fff7ed", borderColor: "#fed7aa", color: "#9a3412" }}>
            Recorded payments, the paid amount, outstanding balance, and existing payment terms will stay attached to this plot and transfer to the new owner.
          </div>
          <label className="flex items-start gap-2 text-xs text-gray-700">
            <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} className="mt-0.5" />
            <span>I confirm the payment history and remaining balance transfer with this plot.</span>
          </label>
          {err && <p role="alert" className="text-xs text-red-600">{err}</p>}
        </div>
        <div className="px-5 py-4 border-t flex gap-2" style={{ borderColor: "var(--border)" }}>
          <button type="button" onClick={onClose} disabled={saving} className="flex-1 py-2.5 rounded-lg border text-sm font-semibold text-gray-600" style={{ borderColor: "var(--border)" }}>Cancel</button>
          <button type="button" onClick={submit} disabled={saving || !confirmed || !memberId}
            className="flex-1 py-2.5 rounded-lg text-sm font-bold text-white disabled:opacity-50" style={{ background: "#4f46e5" }}>
            {saving ? "Transferring…" : "Transfer Plot"}
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── Plot Payment Modal ───────────────────────────────────────────────────────

type PayMethod = "cash" | "mpesa" | "bank" | "cheque" | "commission";

const PLOT_METHOD_META: Record<PayMethod, { label: string; icon: string; color: string; bg: string }> = {
  cash:       { label: "Cash",          icon: "💵", color: "#16a34a", bg: "#f0fdf4" },
  mpesa:      { label: "M-Pesa",        icon: "📱", color: "#22c55e", bg: "#f0fdf4" },
  bank:       { label: "Bank Transfer", icon: "🏦", color: "#2563eb", bg: "#eff6ff" },
  cheque:     { label: "Cheque",        icon: "📝", color: "#7c3aed", bg: "#f5f3ff" },
  commission: { label: "Commission",    icon: "🤝", color: "#b45309", bg: "#fef3c7" },
};

export { type PayMethod, PLOT_METHOD_META };

export function PlotPaymentModal({ plot, projectName, assignedName, memberPhone, isAdmin = false, onClose, onSave }: {
  plot: Plot;
  projectName?: string;
  assignedName?: string;
  memberPhone?: string;
  isAdmin?: boolean;
  onClose: () => void;
  onSave: (amount: number, method: PayMethod, reference?: string, viaStk?: boolean, phone?: string, extras?: { paidBy?: string; comment?: string; paymentDate?: string }) => Promise<void>;
}) {
  const due = Math.max(0, Number(plot.price) - Number(plot.paid_amount));
  const [step, setStep] = useState<"amount" | "method">("amount");
  const [amount, setAmount] = useState("");
  const [paymentDate, setPaymentDate] = useState(new Date().toISOString().slice(0, 10));

  const [enabledMethods, setEnabledMethods] = useState<PayMethod[]>(() => {
    if (!isAdmin) return ["mpesa"];
    const cfg = getPaymentSettings();
    const extra = (["cash", "bank", "cheque"] as const).filter((m) => cfg.methods[m]);
    return [...new Set(["mpesa", ...extra, "commission"])] as PayMethod[];
  });
  useEffect(() => {
    if (!isAdmin) { setEnabledMethods(["mpesa"]); return; }
    getEnabledPaymentMethodKeys().then((keys) => setEnabledMethods([...keys as PayMethod[], "commission"])).catch(() => {});
  }, [isAdmin]);
  const [method, setMethod] = useState<PayMethod>("mpesa");
  const [mpesaMode, setMpesaMode] = useState<"stk" | "manual">("stk");
  const [manualRef, setManualRef] = useState("");
  const [manualPaidBy, setManualPaidBy] = useState(assignedName ?? "");
  const [manualPhone, setManualPhone] = useState(memberPhone ?? "");
  const [manualComment, setManualComment] = useState("");
  const [reference, setReference] = useState("");
  const [chequeNo, setChequeNo] = useState("");
  const [bankName, setBankName] = useState("");
  const [processing, setProcessing] = useState(false);
  const [err, setErr] = useState("");

  // STK state
  const [stkPhone, setStkPhone] = useState(memberPhone ?? "");
  const [stkState, setStkState] = useState<"idle" | "pushing" | "waiting" | "success" | "failed">("idle");
  const [stkError, setStkError] = useState("");
  const [stkReceipt, setStkReceipt] = useState("");
  const [checkoutId, setCheckoutId] = useState("");
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const pollCount = useRef(0);
  const [waitCountdown, setWaitCountdown]   = useState(3);
  const [closeCountdown, setCloseCountdown] = useState(5);
  const waitCountRef  = useRef<ReturnType<typeof setInterval> | null>(null);
  const closeCountRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const pendingComplete = useRef<{ receipt: string; phone: string } | null>(null);

  const parsedAmount = Math.min(parseFloat(amount) || 0, due);

  const handleProceed = () => {
    if (!parsedAmount || parsedAmount <= 0) return;
    setStep("method");
  };

  const sendStk = async () => {
    if (!stkPhone.trim()) { setErr("Enter a phone number"); return; }
    setErr(""); setStkState("pushing");
    try {
      const { data, error } = await supabase.functions.invoke("mpesa-stk", {
        body: {
          action: "push",
          phone: stkPhone.trim(),
          amount: Math.round(parsedAmount),
          accountRef: (projectName ? `${projectName}/Plot ${plot.plot_number}` : `Plot ${plot.plot_number}`).slice(0, 12),
          description: (projectName ? `${projectName}/Plot ${plot.plot_number}` : `Plot ${plot.plot_number}`).slice(0, 50),
        },
      });
      if (error) throw error;
      if (!data?.success) throw new Error(data?.error ?? "STK push failed");
      setCheckoutId(data.CheckoutRequestID ?? "");
      // Start 3-second waiting countdown
      setWaitCountdown(3);
      if (waitCountRef.current) clearInterval(waitCountRef.current);
      waitCountRef.current = setInterval(() => {
        setWaitCountdown((n) => {
          if (n <= 1) { clearInterval(waitCountRef.current!); return 0; }
          return n - 1;
        });
      }, 1000);
      setStkState("waiting");
    } catch (e: any) {
      setStkState("failed");
      setStkError(e.message ?? "STK push failed");
    }
  };

  useEffect(() => {
    if (stkState !== "waiting" || !checkoutId) return;
    pollCount.current = 0;
    const poll = async () => {
      pollCount.current += 1;
      if (pollCount.current > 18) {
        clearInterval(pollRef.current!);
        setStkState("failed");
        setStkError("Timed out. Try again or use Manual Code.");
        return;
      }
      try {
        const { data } = await supabase.functions.invoke("mpesa-stk", {
          body: { action: "query", checkoutRequestId: checkoutId },
        });
        const rc = String(data?.ResultCode ?? data?.errorCode ?? "");
        if (rc === "0") {
          clearInterval(pollRef.current!);

          // 1. Try receipt from query response CallbackMetadata (populated by edge fn if callback already stored)
          const queryItems: { Name: string; Value?: string | number }[] = data?.CallbackMetadata?.Item ?? [];
          let receipt = String(queryItems.find((i) => i.Name === "MpesaReceiptNumber")?.Value ?? "");

          // 2. If not there, read the callback stored in app_settings directly from the client
          if (!receipt) {
            try {
              const { data: cbRow } = await supabase
                .from("app_settings")
                .select("value")
                .eq("key", "mpesa_callback_last")
                .maybeSingle();
              if (cbRow?.value) {
                const stkCb = (cbRow.value as any)?.Body?.stkCallback ?? cbRow.value;
                const cbItems: { Name: string; Value?: string | number }[] =
                  stkCb?.CallbackMetadata?.Item ?? [];
                receipt = String(cbItems.find((i) => i.Name === "MpesaReceiptNumber")?.Value ?? "");
              }
            } catch { /* best-effort */ }
          }

          // 3. Last resort: use the final numeric segment of the checkout ID (still unique, no long prefix)
          if (!receipt) {
            receipt = checkoutId.replace(/^ws_CO_\d{14}/, "").replace(/\D/g, "").slice(-10) || checkoutId.slice(-10);
          }

          setStkReceipt(receipt);
          setStkState("success");
          pendingComplete.current = { receipt, phone: stkPhone };
          // Start 5-second close countdown
          setCloseCountdown(5);
          if (closeCountRef.current) clearInterval(closeCountRef.current);
          closeCountRef.current = setInterval(() => {
            setCloseCountdown((n) => {
              if (n <= 1) {
                clearInterval(closeCountRef.current!);
                const p = pendingComplete.current;
                if (p) { onSave(parsedAmount, "mpesa", p.receipt, true, p.phone, isAdmin ? { paymentDate } : undefined).then(() => onClose()).catch(() => onClose()); }
                return 0;
              }
              return n - 1;
            });
          }, 1000);
        } else if (rc === "1032" || rc === "2001") {
          clearInterval(pollRef.current!);
          setStkState("failed");
          setStkError(data?.ResultDesc ?? "Payment cancelled or wrong PIN.");
        }
      } catch { /* keep polling */ }
    };
    pollRef.current = setInterval(poll, 5000);
    return () => { if (pollRef.current) clearInterval(pollRef.current); };
  }, [stkState, checkoutId]);

  const resetStk = () => {
    if (pollRef.current) clearInterval(pollRef.current);
    if (waitCountRef.current) clearInterval(waitCountRef.current);
    if (closeCountRef.current) clearInterval(closeCountRef.current);
    pendingComplete.current = null;
    setStkState("idle"); setStkError(""); setStkReceipt(""); setCheckoutId("");
    setWaitCountdown(3); setCloseCountdown(5);
  };

  const handlePay = async () => {
    setErr("");
    if (method === "mpesa" && mpesaMode === "manual" && !manualRef.trim()) { setErr("Enter M-Pesa transaction code"); return; }
    setProcessing(true);
    try {
      const ref =
        method === "mpesa" ? manualRef.trim() :
        method === "cheque" ? chequeNo :
        method === "bank" ? `${bankName} ${reference}`.trim() :
        reference;
      const isManualMpesa = method === "mpesa" && mpesaMode === "manual";
      await onSave(
        parsedAmount, method, ref || undefined, false,
        isManualMpesa ? (manualPhone || undefined) : undefined,
        isManualMpesa
          ? { paidBy: manualPaidBy || undefined, comment: manualComment || undefined, paymentDate: isAdmin ? paymentDate : undefined }
          : (isAdmin ? { paymentDate } : undefined),
      );
      onClose();
    } catch (e: any) {
      setErr(e.message);
      setProcessing(false);
    }
  };

  const isStkBusy = stkState === "pushing" || stkState === "waiting" || stkState === "success";

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: "rgba(0,0,0,0.5)" }}>
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 flex items-center justify-between border-b" style={{ background: "#f8fafc", borderColor: "var(--border)" }}>
          <div>
            <p className="font-bold text-sm" style={{ color: "#1a202c" }}>
              {step === "amount" ? `Record Payment — ${plot.plot_number}` : "Select Payment Method"}
            </p>
            {assignedName && <p className="text-xs text-gray-400 mt-0.5">{assignedName}</p>}
          </div>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600"><X size={18} /></button>
        </div>

        <div className="p-5 space-y-4">
          {step === "amount" ? (
            <>
              <p className="text-xs text-gray-500">Outstanding: <span className="font-bold text-red-500">{fmtKESFull(due)}</span></p>
              <input
                type="number" value={amount} onChange={(e) => setAmount(e.target.value)}
                placeholder="Amount (KES)"
                className="w-full border rounded-xl px-3 py-2.5 text-sm focus:outline-none"
                style={{ borderColor: "var(--border)" }}
                autoFocus
              />
              {isAdmin && (
                <div>
                  <label className="text-xs font-semibold text-gray-500 mb-1 block">Payment Date</label>
                  <input
                    type="date"
                    value={paymentDate}
                    onChange={(e) => setPaymentDate(e.target.value)}
                    className="w-full border rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-200"
                    style={{ borderColor: "var(--border)" }}
                  />
                </div>
              )}
              <button onClick={handleProceed} disabled={!parsedAmount || parsedAmount <= 0}
                className="w-full py-3 rounded-xl text-sm font-bold text-white disabled:opacity-60"
                style={{ background: "#2563eb" }}>
                Proceed to Payment →
              </button>
            </>
          ) : (
            <>
              {/* Amount pill */}
              <div className="flex items-center justify-between bg-gray-50 rounded-xl px-4 py-3">
                <span className="text-xs font-semibold text-gray-500 uppercase tracking-wider">Amount</span>
                <span className="text-xl font-bold" style={{ color: "#1a202c" }}>{fmtKESFull(parsedAmount)}</span>
              </div>

              {/* Method grid */}
              <div className="grid grid-cols-2 gap-2">
                {enabledMethods.map((m) => {
                  const meta = PLOT_METHOD_META[m];
                  return (
                    <button key={m} onClick={() => { setMethod(m); setErr(""); if (m !== "mpesa") resetStk(); }}
                      className="flex items-center gap-2 px-3 py-2.5 rounded-xl border-2 text-left transition-all"
                      style={{
                        borderColor: method === m ? meta.color : "var(--border)",
                        background: method === m ? meta.bg : "white",
                      }}>
                      <span className="text-lg">{meta.icon}</span>
                      <span className="text-xs font-semibold" style={{ color: meta.color }}>{meta.label}</span>
                    </button>
                  );
                })}
              </div>

              {/* M-Pesa with STK push */}
              {method === "mpesa" && (
                <div>
                  {isAdmin && (
                    <div className="flex rounded-xl overflow-hidden border mb-3" style={{ borderColor: "var(--border)" }}>
                      <button onClick={() => { setMpesaMode("stk"); setErr(""); resetStk(); }}
                        className="flex-1 py-2 text-xs font-bold transition-colors"
                        style={{ background: mpesaMode === "stk" ? "#16a34a" : "#f9fafb", color: mpesaMode === "stk" ? "#fff" : "#64748b" }}>
                        📱 STK Push
                      </button>
                      <button onClick={() => { setMpesaMode("manual"); setErr(""); }}
                        className="flex-1 py-2 text-xs font-bold transition-colors"
                        style={{ background: mpesaMode === "manual" ? "#16a34a" : "#f9fafb", color: mpesaMode === "manual" ? "#fff" : "#64748b" }}>
                        ✍️ Manual Code
                      </button>
                    </div>
                  )}

                  {mpesaMode === "stk" && (
                    <div className="space-y-3">
                      {(stkState === "idle" || stkState === "failed") && (
                        <>
                          <div>
                            <label className="text-xs font-semibold text-gray-500 mb-1 block">Phone Number</label>
                            <input value={stkPhone} onChange={(e) => setStkPhone(e.target.value)}
                              placeholder="e.g. 0712345678"
                              className="w-full border rounded-xl px-3 py-2.5 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-green-200"
                              style={{ borderColor: "var(--border)" }} />
                          </div>
                          {stkState === "failed" && stkError && (
                            <div className="text-xs text-red-600 bg-red-50 rounded-lg px-3 py-2">{stkError}</div>
                          )}
                          {err && <p className="text-xs text-red-500 bg-red-50 rounded-lg px-3 py-2">{err}</p>}
                          <button onClick={sendStk}
                            className="w-full py-2.5 rounded-xl text-sm font-bold text-white"
                            style={{ background: "#16a34a" }}>
                            {stkState === "failed" ? "Retry STK Push" : "Send STK Push"}
                          </button>
                        </>
                      )}
                      {stkState === "pushing" && (
                        <div className="flex flex-col items-center py-6 gap-3">
                          <Loader2 size={28} className="animate-spin text-green-500" />
                          <p className="text-sm font-medium text-gray-600">Sending push notification…</p>
                        </div>
                      )}
                      {stkState === "waiting" && (
                        <div className="flex flex-col items-center py-6 gap-3">
                          <div className="relative w-20 h-20">
                            <svg className="w-20 h-20 -rotate-90" viewBox="0 0 80 80">
                              <circle cx="40" cy="40" r="34" fill="none" stroke="#dcfce7" strokeWidth="6" />
                              <circle cx="40" cy="40" r="34" fill="none" stroke="#22c55e" strokeWidth="6"
                                strokeDasharray={`${2 * Math.PI * 34}`}
                                strokeDashoffset={`${2 * Math.PI * 34 * (1 - waitCountdown / 3)}`}
                                style={{ transition: "stroke-dashoffset 0.9s linear" }}
                                strokeLinecap="round" />
                            </svg>
                            <div className="absolute inset-0 flex items-center justify-center">
                              {waitCountdown > 0
                                ? <span className="text-2xl font-black" style={{ color: "#16a34a" }}>{waitCountdown}</span>
                                : <div className="w-8 h-8 rounded-full border-4 border-green-200 border-t-green-500 animate-spin" />
                              }
                            </div>
                          </div>
                          <p className="text-sm font-bold text-gray-700">M-Pesa Prompt Sent</p>
                          <p className="text-xs font-semibold text-green-600">
                            {waitCountdown > 0 ? `Check your phone in ${waitCountdown}s…` : "Waiting for confirmation…"}
                          </p>
                          <p className="text-xs text-gray-400 text-center px-4">Enter your M-Pesa PIN on your phone to confirm</p>
                          <button onClick={resetStk} className="text-xs text-gray-400 underline mt-1">Cancel</button>
                        </div>
                      )}
                      {stkState === "success" && (
                        <div className="flex flex-col items-center py-6 gap-3">
                          <div className="relative w-20 h-20">
                            <svg className="w-20 h-20 -rotate-90" viewBox="0 0 80 80">
                              <circle cx="40" cy="40" r="34" fill="none" stroke="#dcfce7" strokeWidth="6" />
                              <circle cx="40" cy="40" r="34" fill="none" stroke="#22c55e" strokeWidth="6"
                                strokeDasharray={`${2 * Math.PI * 34}`}
                                strokeDashoffset={`${2 * Math.PI * 34 * (closeCountdown / 5)}`}
                                style={{ transition: "stroke-dashoffset 0.9s linear" }}
                                strokeLinecap="round" />
                            </svg>
                            <div className="absolute inset-0 flex items-center justify-center">
                              <CheckCircle2 size={28} className="text-green-500" />
                            </div>
                          </div>
                          <p className="text-sm font-bold text-green-700">Payment Confirmed!</p>
                          {stkReceipt && <p className="text-xs text-gray-500 font-mono">Receipt: {stkReceipt}</p>}
                          <p className="text-xs text-gray-400">
                            Closing in <span className="font-bold text-green-600">{closeCountdown}s</span>…
                          </p>
                        </div>
                      )}
                      {!isStkBusy && (
                        <button onClick={onClose} className="w-full py-2.5 rounded-xl border text-sm font-semibold text-gray-500 hover:bg-gray-50" style={{ borderColor: "var(--border)" }}>Cancel</button>
                      )}
                    </div>
                  )}

                  {isAdmin && mpesaMode === "manual" && (
                    <div className="space-y-3">
                      <div>
                        <label className="text-xs font-semibold text-gray-500 mb-1 block">M-Pesa Transaction Code</label>
                        <input type="text" value={manualRef} onChange={(e) => setManualRef(e.target.value.toUpperCase())}
                          placeholder="e.g. QHX4XXXXXXX"
                          className="w-full border rounded-xl px-3 py-2.5 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-green-200"
                          style={{ borderColor: "var(--border)" }} />
                        <p className="text-xs text-gray-400 mt-1">Enter the M-Pesa confirmation code from the customer's SMS</p>
                      </div>
                      <div>
                        <label className="text-xs font-semibold text-gray-500 mb-1 block">Paid By</label>
                        <input type="text" value={manualPaidBy} onChange={(e) => setManualPaidBy(e.target.value)}
                          placeholder="Name of payer"
                          className="w-full border rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-green-200"
                          style={{ borderColor: "var(--border)" }} />
                      </div>
                      <div>
                        <label className="text-xs font-semibold text-gray-500 mb-1 block">Phone</label>
                        <input type="text" value={manualPhone} onChange={(e) => setManualPhone(e.target.value)}
                          placeholder="e.g. 0712345678"
                          className="w-full border rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-green-200"
                          style={{ borderColor: "var(--border)" }} />
                      </div>
                      <div>
                        <label className="text-xs font-semibold text-gray-500 mb-1 block">Comments</label>
                        <input type="text" value={manualComment} onChange={(e) => setManualComment(e.target.value)}
                          placeholder="Optional note"
                          className="w-full border rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-green-200"
                          style={{ borderColor: "var(--border)" }} />
                      </div>
                      {err && <p className="text-xs text-red-500 bg-red-50 rounded-lg px-3 py-2">{err}</p>}
                      <div className="flex gap-2">
                        <button onClick={onClose} className="flex-1 py-2.5 rounded-xl border text-sm font-semibold text-gray-500 hover:bg-gray-50" style={{ borderColor: "var(--border)" }}>Cancel</button>
                        <button onClick={handlePay} disabled={processing}
                          className="flex-1 py-2.5 rounded-xl text-sm font-bold text-white flex items-center justify-center gap-2 disabled:opacity-50"
                          style={{ background: "#16a34a" }}>
                          {processing ? <Loader2 size={14} className="animate-spin" /> : null}
                          Confirm
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {method !== "mpesa" && (
                <>
                  {method === "cash" && (
                    <input type="text" value={reference} onChange={(e) => setReference(e.target.value)}
                      placeholder="Reference / receipt no. (optional)"
                      className="w-full border rounded-xl px-3 py-2.5 text-sm focus:outline-none"
                      style={{ borderColor: "var(--border)" }} />
                  )}
                  {method === "bank" && (
                    <div className="space-y-2">
                      <input type="text" value={bankName} onChange={(e) => setBankName(e.target.value)}
                        placeholder="Bank name"
                        className="w-full border rounded-xl px-3 py-2.5 text-sm focus:outline-none"
                        style={{ borderColor: "var(--border)" }} />
                      <input type="text" value={reference} onChange={(e) => setReference(e.target.value)}
                        placeholder="Transaction / reference no."
                        className="w-full border rounded-xl px-3 py-2.5 text-sm focus:outline-none"
                        style={{ borderColor: "var(--border)" }} />
                    </div>
                  )}
                  {method === "cheque" && (
                    <input type="text" value={chequeNo} onChange={(e) => setChequeNo(e.target.value)}
                      placeholder="Cheque number"
                      className="w-full border rounded-xl px-3 py-2.5 text-sm focus:outline-none"
                      style={{ borderColor: "var(--border)" }} />
                  )}
                  {err && <p className="text-xs text-red-500 font-medium bg-red-50 rounded-lg px-3 py-2">{err}</p>}
                  <div className="flex gap-2 pt-1">
                    <button onClick={() => { setStep("amount"); setErr(""); }}
                      className="flex-1 py-2.5 rounded-xl border text-sm font-semibold text-gray-500 hover:bg-gray-50"
                      style={{ borderColor: "var(--border)" }}>Back</button>
                    <button onClick={handlePay} disabled={processing}
                      className="flex-1 py-2.5 rounded-xl text-sm font-bold text-white flex items-center justify-center gap-2 disabled:opacity-50"
                      style={{ background: PLOT_METHOD_META[method].color }}>
                      {processing ? <Loader2 size={14} className="animate-spin" /> : null}
                      Confirm Payment
                    </button>
                  </div>
                </>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

// ─── Edit Plot Payment Modal ─────────────────────────────────────────────────

function EditPlotPaymentModal({ payment, plotNumber, onClose, onSaved }: {
  payment: PlotPayment;
  plotNumber: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  let parsed: Record<string, string> = {};
  try { parsed = JSON.parse(payment.notes ?? "") ?? {}; } catch { /* plain text */ }

  const [date, setDate] = useState(payment.payment_date?.slice(0, 10) ?? "");
  const [amount, setAmount] = useState(String(payment.amount));
  const [method, setMethod] = useState(parsed.method ?? "");
  const [ref, setRef] = useState(parsed.ref ?? "");
  const [paidBy, setPaidBy] = useState(parsed.paidBy ?? "");
  const [phone, setPhone] = useState(parsed.phone ?? "");
  const [fine, setFine] = useState(parsed.fine ?? "");
  const [status, setStatus] = useState(parsed.status ?? "");
  const [note, setNote] = useState(parsed.note ?? "");
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");
  const [enabledMethods, setEnabledMethods] = useState<PayMethod[]>(() => {
    const cfg = getPaymentSettings();
    const extra = (["cash", "bank", "cheque"] as const).filter((m) => cfg.methods[m]);
    return [...new Set(["mpesa", ...extra, "commission"])] as PayMethod[];
  });
  useEffect(() => {
    getEnabledPaymentMethodKeys().then((keys) => setEnabledMethods([...keys as PayMethod[], "commission"])).catch(() => {});
  }, []);

  const handleSave = async () => {
    const amt = parseFloat(amount);
    if (!date || isNaN(amt) || amt <= 0) { setErr("Date and a valid amount are required."); return; }
    setSaving(true); setErr("");
    try {
      const notes = JSON.stringify({ method, ref, paidBy, phone, fine, status, note });
      await plotPaymentsApi.update(payment.id, { amount: amt, notes, payment_date: date });
      logActivity({
        category: "plot",
        action: "update",
        description: `Plot payment #${payment.id} edited on plot ${plotNumber} — KES ${amt.toLocaleString()}`,
        meta: { payment_id: payment.id, amount: amt, method, ref },
      });
      onSaved();
    } catch (e: any) {
      setErr(e.message ?? "Save failed");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: "rgba(0,0,0,0.55)" }}>
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden">
        <div className="px-5 py-3 flex items-center justify-between" style={{ background: "#1e3a5f" }}>
          <span className="font-bold text-white text-sm">Edit Payment — Plot {plotNumber}</span>
          <button onClick={onClose} className="text-white/70 hover:text-white"><X size={16} /></button>
        </div>
        <div className="p-5 space-y-3 max-h-[70vh] overflow-y-auto">
          {err && <p className="text-xs text-red-600 bg-red-50 px-3 py-2 rounded-lg">{err}</p>}
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="text-[10px] font-semibold text-gray-500 uppercase tracking-wide">Date *</span>
              <input type="date" value={date} onChange={e => setDate(e.target.value)}
                className="mt-1 w-full border rounded-lg px-2 py-1.5 text-xs" style={{ borderColor: "var(--border)" }} />
            </label>
            <label className="block">
              <span className="text-[10px] font-semibold text-gray-500 uppercase tracking-wide">Amount (KES) *</span>
              <input type="number" value={amount} onChange={e => setAmount(e.target.value)} min="0" step="0.01"
                className="mt-1 w-full border rounded-lg px-2 py-1.5 text-xs" style={{ borderColor: "var(--border)" }} />
            </label>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <span className="text-[10px] font-semibold text-gray-500 uppercase tracking-wide block mb-1.5">Payment Method</span>
              <div className="grid grid-cols-2 gap-1.5">
                {enabledMethods.map((m) => {
                  const meta = PLOT_METHOD_META[m];
                  return (
                    <button key={m} type="button" onClick={() => setMethod(m)}
                      className="flex items-center gap-1.5 px-2.5 py-2 rounded-lg border-2 text-left transition-all"
                      style={{ borderColor: method === m ? meta.color : "var(--border)", background: method === m ? meta.bg : "#fafafa" }}>
                      <span className="text-base leading-none">{meta.icon}</span>
                      <span className="text-[11px] font-bold" style={{ color: method === m ? meta.color : "#64748b" }}>{meta.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
            <label className="block">
              <span className="text-[10px] font-semibold text-gray-500 uppercase tracking-wide">TXN Code / Ref</span>
              <input value={ref} onChange={e => setRef(e.target.value)}
                className="mt-1 w-full border rounded-lg px-2 py-1.5 text-xs" style={{ borderColor: "var(--border)" }} />
            </label>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="text-[10px] font-semibold text-gray-500 uppercase tracking-wide">Paid By</span>
              <input value={paidBy} onChange={e => setPaidBy(e.target.value)}
                className="mt-1 w-full border rounded-lg px-2 py-1.5 text-xs" style={{ borderColor: "var(--border)" }} />
            </label>
            <label className="block">
              <span className="text-[10px] font-semibold text-gray-500 uppercase tracking-wide">Phone</span>
              <input value={phone} onChange={e => setPhone(e.target.value)}
                className="mt-1 w-full border rounded-lg px-2 py-1.5 text-xs" style={{ borderColor: "var(--border)" }} />
            </label>
          </div>
          <label className="block">
            <span className="text-[10px] font-semibold text-gray-500 uppercase tracking-wide">Status</span>
            <input value={status} onChange={e => setStatus(e.target.value)}
              className="mt-1 w-full border rounded-lg px-2 py-1.5 text-xs" style={{ borderColor: "var(--border)" }} />
          </label>
          <label className="block">
            <span className="text-[10px] font-semibold text-gray-500 uppercase tracking-wide">Comments</span>
            <textarea value={note} onChange={e => setNote(e.target.value)} rows={3}
              className="mt-1 w-full border rounded-lg px-2 py-1.5 text-xs resize-none" style={{ borderColor: "var(--border)" }} />
          </label>
        </div>
        <div className="px-5 py-3 border-t flex gap-2 justify-end" style={{ borderColor: "var(--border)" }}>
          <button onClick={onClose} className="px-4 py-2 rounded-xl border text-xs font-semibold text-gray-500 hover:bg-gray-50"
            style={{ borderColor: "var(--border)" }}>Cancel</button>
          <button onClick={handleSave} disabled={saving}
            className="px-4 py-2 rounded-xl text-xs font-bold text-white disabled:opacity-50 flex items-center gap-1.5"
            style={{ background: "#1e3a5f" }}>
            {saving ? <Loader2 size={12} className="animate-spin" /> : <Edit2 size={12} />}
            {saving ? "Saving…" : "Save Changes"}
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── Assigned Plot Card (used in member dashboards) ───────────────────────────

export function PlotPaymentsPanel({ plot, onPay, onRefresh }: {
  plot: Plot & { project?: Project };
  onPay?: () => void;
  onRefresh?: () => void;
}) {
  const isInstalment = plot.payment_mode === "installment";
  const price = Number(plot.price);
  const paid = Number(plot.paid_amount);
  const due = Math.max(0, price - paid);
  const pct = price > 0 ? Math.round((paid / price) * 100) : 0;
  const expanded = true; // the panel is only mounted while open
  const [tab, setTab] = useState<"schedule" | "history">(isInstalment ? "schedule" : "history");
  const [payments, setPayments] = useState<PlotPayment[]>([]);
  const [loadingPay, setLoadingPay] = useState(false);
  const [loadErr, setLoadErr] = useState("");
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [reconciling, setReconciling] = useState(false);
  const [editPayment, setEditPayment] = useState<PlotPayment | null>(null);
  const handleReconcile = async () => {
    const historySum = payments.reduce((s, p) => s + Number(p.amount), 0);
    const gap = paid - historySum;
    if (gap <= 0) return;
    setReconciling(true);
    try {
      await plotPaymentsApi.insert(plot.id, gap, "Historical payment (reconciled)", new Date().toISOString().split("T")[0]);
      await loadPayments();
    } catch { /* ignore */ }
    finally { setReconciling(false); }
  };

  const loadPayments = useCallback(async () => {
    setLoadingPay(true);
    setLoadErr("");
    try {
      const data = await plotPaymentsApi.listByPlot(plot.id);
      setPayments(data);
    } catch (e: any) {
      setLoadErr(e.message ?? "Failed to load payments");
      setPayments([]);
    } finally { setLoadingPay(false); }
  }, [plot.id]);

  useEffect(() => {
    if (expanded) loadPayments();
  }, [expanded, loadPayments]);

  const handleDelete = async (id: number) => {
    setDeletingId(id);
    try {
      await plotPaymentsApi.remove(id);
      logActivity({ category: "plot", action: "delete", description: `Plot payment #${id} deleted from plot ${plot.plot_number}`, meta: { payment_id: id, plot_id: plot.id } });
      setPayments((prev) => prev.filter((p) => p.id !== id));
      onRefresh?.();
    } catch { /* ignore */ }
    finally { setDeletingId(null); setConfirmDeleteId(null); }
  };

  // ── Instalment schedule ───────────────────────────────────────────────────
  const dur = plot.loan_duration_months || 12;
  const interestAmt = plot.interest_type === "percentage"
    ? price * (Number(plot.interest_amount || 0) / 100)
    : Number(plot.interest_amount || 0);
  const totalPayable = price + interestAmt;
  const monthlyInstalment = dur > 0 ? totalPayable / dur : totalPayable;

  // Start date: earliest payment_date or today
  const startDate = (() => {
    if (payments.length > 0) {
      const sorted = [...payments].sort((a, b) =>
        new Date(a.payment_date || a.created_at).getTime() - new Date(b.payment_date || b.created_at).getTime()
      );
      const d = new Date(sorted[0].payment_date || sorted[0].created_at);
      d.setDate(1);
      return d;
    }
    const d = new Date();
    d.setDate(1);
    return d;
  })();

  const paidInstalments = monthlyInstalment > 0 ? Math.floor(paid / monthlyInstalment) : 0;
  const today = new Date();

  const schedule = Array.from({ length: dur }, (_, i) => {
    const dueDate = new Date(startDate);
    dueDate.setMonth(dueDate.getMonth() + i);
    const isPaid = i < paidInstalments;
    const isOverdue = !isPaid && dueDate < today;
    return {
      n: i + 1,
      dueDate,
      amount: monthlyInstalment,
      status: isPaid ? "paid" : isOverdue ? "overdue" : "upcoming",
    };
  });

  const TABLE_HEADER = "grid px-3 py-1.5 text-white text-[10px] font-semibold";
  const TABLE_ROW = "grid px-3 py-1.5 items-center text-xs";

  return (
    <div>
      {/* ── Expanded panel ── */}
      {expanded && (
        <div className="border-t" style={{ borderColor: "var(--border)" }}>
          {/* Tabs — only shown for instalment plots */}
          {isInstalment && (
            <div className="flex border-b" style={{ borderColor: "var(--border)" }}>
              {(["schedule", "history"] as const).map((t) => (
                <button key={t} onClick={() => setTab(t)}
                  className="flex-1 py-2 text-[11px] font-bold transition-colors"
                  style={tab === t
                    ? { background: "#1e3a5f", color: "#fff" }
                    : { background: "#f8fafc", color: "#64748b" }}>
                  {t === "schedule" ? "📅 Payment Schedule" : "📋 Payment History"}
                </button>
              ))}
            </div>
          )}

          {loadingPay ? (
            <div className="flex justify-center py-4"><Loader2 size={14} className="animate-spin text-gray-300" /></div>
          ) : loadErr ? (
            <div className="px-4 py-3 flex items-center gap-2">
              <AlertCircle size={13} color="#ef4444" />
              <p className="text-xs text-red-500">{loadErr}</p>
              <button onClick={loadPayments} className="ml-auto text-xs font-semibold text-indigo-500 hover:underline">Retry</button>
            </div>
          ) : (
            <>
              {/* ── Schedule tab ── */}
              {tab === "schedule" && isInstalment && (
                <div>
                  <div className={TABLE_HEADER} style={{ background: "#1e3a5f", gridTemplateColumns: "28px 1fr 1fr 72px 72px" }}>
                    <span>#</span>
                    <span>Due Date</span>
                    <span>Amount</span>
                    <span>Status</span>
                    <span />
                  </div>
                  {schedule.map((row, i) => {
                    const statusStyle =
                      row.status === "paid"    ? { color: "#16a34a", bg: "#f0fdf4" } :
                      row.status === "overdue" ? { color: "#dc2626", bg: "#fef2f2" } :
                                                 { color: "#2563eb", bg: "#eff6ff" };
                    return (
                      <div key={row.n} className={TABLE_ROW}
                        style={{ gridTemplateColumns: "28px 1fr 1fr 72px 72px", background: i % 2 === 0 ? "#dbeafe" : "#ffffff", borderBottom: "1px solid #e2e8f0" }}>
                        <span className="font-bold text-gray-400">{row.n}</span>
                        <span className="text-gray-600">
                          {row.dueDate.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })}
                        </span>
                        <span className="font-semibold" style={{ color: "#1a202c" }}>{fmtKES(row.amount)}</span>
                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full w-fit"
                          style={{ color: statusStyle.color, background: statusStyle.bg }}>
                          {row.status === "paid" ? "✓ Paid" : row.status === "overdue" ? "Overdue" : "Upcoming"}
                        </span>
                        {row.status !== "paid" ? (
                          <button onClick={onPay}
                            className="flex items-center justify-center gap-1 text-[10px] font-bold px-2 py-1 rounded-lg text-white w-full"
                            style={{ background: row.status === "overdue" ? "#dc2626" : "#22c55e" }}>
                            <Wallet size={10} /> Pay
                          </button>
                        ) : (
                          <span />
                        )}
                      </div>
                    );
                  })}
                  {/* Summary footer */}
                  <div className="px-3 py-2 flex justify-between items-center text-[10px]"
                    style={{ background: "#f0f4ff", borderTop: "1px solid #e2e8f0" }}>
                    <span className="text-gray-500">Total payable</span>
                    <span className="font-bold" style={{ color: "#1e3a5f" }}>{fmtKESFull(totalPayable)}</span>
                  </div>
                </div>
              )}

              {/* ── History tab ── */}
              {tab === "history" && (
                <div>
                  {/* Reconcile banner — shown when paid_amount > sum of history rows */}
                  {(() => {
                    const historySum = payments.reduce((s, p) => s + Number(p.amount), 0);
                    const gap = paid - historySum;
                    if (gap <= 0) return null;
                    return (
                      <div className="mx-3 mt-2 mb-1 flex items-center gap-2 px-3 py-2 rounded-lg text-xs"
                        style={{ background: "#fefce8", border: "1px solid #fde047" }}>
                        <AlertCircle size={13} color="#ca8a04" className="flex-shrink-0" />
                        <span className="text-amber-700 flex-1">
                          <strong>{fmtKESFull(gap)}</strong> paid but not in history records.
                        </span>
                        <button onClick={handleReconcile} disabled={reconciling}
                          className="flex-shrink-0 text-[10px] font-bold px-2 py-1 rounded-md text-white disabled:opacity-50"
                          style={{ background: "#ca8a04" }}>
                          {reconciling ? "Adding…" : "Add Record"}
                        </button>
                      </div>
                    );
                  })()}
                  {payments.length === 0 ? (
                    <p className="px-4 py-3 text-xs text-gray-400 italic">No payment records yet. Use "Add Record" above if payments were made previously.</p>
                  ) : (
                    <>
                      {/* Export PDF toolbar */}
                      <div className="flex justify-end gap-2 px-3 py-1.5" style={{ borderBottom: "1px solid #e2e8f0" }}>
                        <button
                          onClick={() => downloadExcel(
                            `plot-${plot.plot_number}-payments-${new Date().toISOString().slice(0, 10)}`,
                            "Plot Payments",
                            ["Date", "Amount", "Payment Method", "Paid By", "Phone", "Comments"],
                            payments.map((payment) => {
                              let method = "—", note = payment.notes || "—", paidBy = "—", phone = "—";
                              try {
                                const parsed = JSON.parse(payment.notes ?? "");
                                if (parsed && typeof parsed === "object") {
                                  method = parsed.method || "—"; note = parsed.note || "—";
                                  paidBy = parsed.paidBy || "—"; phone = parsed.phone || "—";
                                }
                              } catch { /* legacy text note */ }
                              return [fmtDateTime(payment.payment_date || payment.created_at), Number(payment.amount), method, paidBy, phone, note];
                            }),
                          )}
                          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold hover:opacity-80"
                          style={{ background: "#ecfdf5", color: "#047857", border: "1px solid #a7f3d0" }}>
                          <FileSpreadsheet size={12} /> Export Excel
                        </button>
                        <button
                          onClick={async () => {
                            const co = await getCompanyDetails();
                            const rows = payments.map((p) => {
                              let method = "—", note = "—", paidBy = "—", phone = "—";
                              try {
                                const parsed = JSON.parse(p.notes ?? "");
                                if (parsed && typeof parsed === "object") {
                                  method = parsed.method || "—";
                                  note = parsed.note || "—";
                                  paidBy = parsed.paidBy || "—";
                                  phone = parsed.phone || "—";
                                }
                              } catch { note = p.notes || "—"; }
                              return {
                                date: fmtDateTime(p.payment_date || p.created_at),
                                amount: Number(p.amount),
                                method,
                                ref: "",
                                paidBy,
                                phone,
                                note,
                              };
                            });
                            await downloadPlotPaymentHistoryPdf(
                              plot.plot_number,
                              (plot.project as any)?.project_name ?? "—",
                              rows,
                              paid,
                              due,
                              co,
                            );
                          }}
                          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold hover:opacity-80"
                          style={{ background: "#f0fdf4", color: "#16a34a", border: "1px solid #bbf7d0" }}>
                          <FileDown size={12} /> Export PDF
                        </button>
                      </div>
                      <div className={TABLE_HEADER} style={{ background: "#1e3a5f", gridTemplateColumns: "1fr 1fr 1.2fr 1fr 1fr 1fr auto", fontSize: "10px" }}>
                        <span>Date</span>
                        <span>Amount</span>
                        <span>PMTMethod</span>
                        <span>Paid By</span>
                        <span>Phone</span>
                        <span>Comments</span>
                        <span />
                      </div>
                      {payments.map((p, i) => {
                        let method = "—", note = p.notes || "—", paidBy = "—", phone = "—";
                        try {
                          const parsed = JSON.parse(p.notes ?? "");
                          if (parsed && typeof parsed === "object") {
                            method = parsed.method || "—";
                            note = parsed.note || "—";
                            paidBy = parsed.paidBy || "—";
                            phone = parsed.phone || "—";
                          }
                        } catch { /* plain-text notes from old records */ }
                        return (
                        <div key={p.id} className={TABLE_ROW}
                          style={{ gridTemplateColumns: "1fr 1fr 1.2fr 1fr 1fr 1fr auto", background: i % 2 === 0 ? "#dbeafe" : "#ffffff", borderBottom: "1px solid #e2e8f0" }}>
                          <span className="text-gray-600">
                            {fmtDateTime(p.payment_date || p.created_at)}
                          </span>
                          <span className="font-bold text-green-600">{fmtKESFull(Number(p.amount))}</span>
                          <span className="text-gray-500 truncate pr-1">{method}</span>
                          <span className="text-gray-500 truncate pr-1">{paidBy}</span>
                          <span className="text-gray-500 truncate pr-1">{phone}</span>
                          <span className="text-gray-500 truncate pr-2">{note}</span>
                          <div className="flex items-center gap-1">
                            <button onClick={() => setEditPayment(p)}
                              className="p-1 rounded hover:bg-blue-50 text-blue-400 hover:text-blue-600 transition-colors"
                              title="Edit payment">
                              <Edit2 size={12} />
                            </button>
                            {confirmDeleteId === p.id ? (
                              <>
                                <button onClick={() => handleDelete(p.id)} disabled={deletingId === p.id}
                                  className="text-[10px] font-bold px-1.5 py-0.5 rounded text-white disabled:opacity-50"
                                  style={{ background: "#ef4444" }}>
                                  {deletingId === p.id ? "…" : "Yes"}
                                </button>
                                <button onClick={() => setConfirmDeleteId(null)}
                                  className="text-[10px] font-bold px-1.5 py-0.5 rounded border"
                                  style={{ borderColor: "var(--border)", color: "#64748b" }}>
                                  No
                                </button>
                              </>
                            ) : (
                              <button onClick={() => setConfirmDeleteId(p.id)}
                                className="p-1 rounded hover:bg-red-50 text-red-400 hover:text-red-600 transition-colors">
                                <Trash2 size={12} />
                              </button>
                            )}
                          </div>
                        </div>
                        );
                      })}
                    </>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      )}

      {editPayment && (
        <EditPlotPaymentModal
          payment={editPayment}
          plotNumber={plot.plot_number}
          onClose={() => setEditPayment(null)}
          onSaved={() => { setEditPayment(null); loadPayments(); onRefresh?.(); }}
        />
      )}

    </div>
  );
}

// ─── Member directory (shared, cached) ───────────────────────────────────────
// Plot cards outside the Projects page don't receive member lists, so they load
// them once and share the result.
type DirMember = { id: number; name: string; member_number?: any; phone?: string };
let directoryCache: Promise<{ shareholders: DirMember[]; clients: DirMember[] }> | null = null;
function loadDirectory(force = false) {
  if (!directoryCache || force) {
    directoryCache = Promise.all([
      supabase.from("shareholders").select("id,name,member_number,phone").order("name"),
      supabase.from("clients").select("id,name,member_number,phone").order("name"),
    ]).then(([sh, cl]) => ({ shareholders: (sh.data ?? []) as DirMember[], clients: (cl.data ?? []) as DirMember[] }))
      .catch(() => ({ shareholders: [], clients: [] }));
  }
  return directoryCache;
}
function useDirectory(shareholders?: DirMember[], clients?: DirMember[]) {
  const given = !!shareholders && !!clients;
  const [dir, setDir] = useState<{ shareholders: DirMember[]; clients: DirMember[] }>(
    given ? { shareholders: shareholders!, clients: clients! } : { shareholders: [], clients: [] });
  useEffect(() => {
    if (given) { setDir({ shareholders: shareholders!, clients: clients! }); return; }
    let live = true;
    loadDirectory().then((d) => { if (live) setDir(d); });
    return () => { live = false; };
  }, [given, shareholders, clients]);
  return dir;
}

// ─── Record a plot payment (shared by every plot card) ────────────────────────
export async function recordPlotPayment(args: {
  plot: Plot; projectName?: string; ownerName: string; ownerPhone?: string;
  amount: number; method: PayMethod; ref?: string; phone?: string;
  extras?: { paidBy?: string; comment?: string; paymentDate?: string };
}) {
  const { plot, projectName, ownerName, ownerPhone, amount, method, ref, phone, extras } = args;
  const today = extras?.paymentDate || new Date().toISOString().slice(0, 10);
  let payerName = extras?.paidBy || ownerName;
  let payerPhone = phone ?? ownerPhone ?? "";
  if (method === "mpesa" && ref && !extras?.paidBy) {
    // STK: resolve payer from the latest Safaricom callback (best effort).
    try {
      const { data: cbRow } = await supabase.from("app_settings").select("value").eq("key", "mpesa_callback_last").maybeSingle();
      const stkCb = (cbRow?.value as any)?.Body?.stkCallback ?? cbRow?.value;
      const cbPhone = String((stkCb?.CallbackMetadata?.Item ?? []).find((i: any) => i.Name === "PhoneNumber")?.Value ?? "");
      if (cbPhone) {
        payerPhone = cbPhone;
        const norm = cbPhone.replace(/^254/, "0");
        const [shRows, clRows] = await Promise.all([
          supabase.from("shareholders").select("name").or(`phone.eq.${cbPhone},phone.eq.${norm}`).limit(1),
          supabase.from("clients").select("name").or(`phone.eq.${cbPhone},phone.eq.${norm}`).limit(1),
        ]);
        const found = shRows.data?.[0]?.name ?? clRows.data?.[0]?.name;
        if (found) payerName = found;
      }
    } catch { /* best effort */ }
  }
  const structuredNotes = JSON.stringify({
    method: method === "mpesa" ? "Mpesa" : method === "bank" ? "Bank Transfer" : method === "cheque" ? "Cheque" : method === "commission" ? "Commission" : "Cash",
    ref: ref ?? "", paidBy: payerName, phone: payerPhone, fine: "", status: "", note: extras?.comment ?? "",
  });
  await plotsApi.recordPayment(plot.id, amount, structuredNotes, today);
  logActivity({ category: "plot", action: "payment", description: `Plot ${plot.plot_number} payment of KES ${amount.toLocaleString()} via ${method} by ${payerName}${projectName ? ` in project "${projectName}"` : ""}`, meta: { plot_id: plot.id, amount, method } });
  const smsTo = payerPhone || ownerPhone;
  if (smsTo) sendSms(smsTo, smsTemplates.plotReceipt(payerName, `KES ${amount.toLocaleString()}`, plot.plot_number, ref ?? undefined), SMS_TRIGGERS.plotReceipt).catch(() => {});
  if (method === "mpesa") {
    const { paymentsApi } = await import("@/lib/api");
    const baseComment = `PHONE:${payerPhone}|ACCOUNT:${plot.plot_number}`;
    await paymentsApi.create({
      payment_id: ref ?? undefined, date_paid: today, amount, paid_by: payerName,
      purpose: "Plot Payment", mode: "Mpesa",
      comment: extras?.comment ? `${baseComment} · ${extras.comment}` : baseComment,
    });
  }
}

// ─── Edit Plot (details + assignment, with Unassign / Delete) ─────────────────
function EditPlotFullModal({ plot, projectName, shareholders, clients, onClose, onSaved, onDelete }: {
  plot: Plot; projectName: string;
  shareholders: DirMember[]; clients: DirMember[];
  onClose: () => void;
  onSaved: () => void | Promise<void>;
  onDelete?: () => Promise<void>;
}) {
  const isAssigned = plot.status === "assigned" && !!plot.assigned_to_id;
  const todayStr = new Date().toISOString().split("T")[0];
  const [plotName, setPlotName] = useState(plot.plot_number);
  const [size, setSize] = useState(String(plot.size ?? ""));
  const [plotPrice, setPlotPrice] = useState(String(plot.price ?? 0));
  const [assignTo, setAssignTo] = useState<"shareholder" | "client">(plot.assigned_to_type ?? "shareholder");
  const [memberId, setMemberId] = useState<number | "">(plot.assigned_to_id ?? "");
  const [payMode, setPayMode] = useState<"cash" | "installment">(plot.payment_mode ?? "cash");
  // No saved duration (older plots): estimate it as price ÷ monthly minimum.
  const [duration, setDuration] = useState<number | "">(() => {
    if (plot.loan_duration_months) return plot.loan_duration_months;
    const min = Number(plot.min_monthly_payment ?? 0), price = Number(plot.price ?? 0);
    return isAssigned && min > 0 && price > 0 ? Math.max(1, Math.ceil(price / min)) : "";
  });
  const [intType, setIntType] = useState<"fixed" | "percentage">(plot.interest_type ?? "fixed");
  const [intAmount, setIntAmount] = useState(plot.interest_amount != null ? String(plot.interest_amount) : "");
  const [minMonthly, setMinMonthly] = useState(plot.min_monthly_payment != null ? String(plot.min_monthly_payment) : "");
  const [deadlineDay, setDeadlineDay] = useState<number | "">(plot.deadline ? Number(plot.deadline.slice(8, 10)) : ""); // stays empty if never set
  const [assignedAt, setAssignedAt] = useState(String(plot.assigned_at ?? "").slice(0, 10));
  const [expiryOverride, setExpiryOverride] = useState(String(plot.contract_expiry ?? "").slice(0, 10));
  const expiryValue = expiryOverride || (assignedAt && duration ? addMonthsISO(assignedAt, Number(duration)) : "");
  const termsEstimated = isAssigned && (!plot.assigned_at || !plot.loan_duration_months);
  // No saved assigning date (older plots): use the earlier of the first payment
  // date and the deadline — the same month the arrears schedule already assumes.
  useEffect(() => {
    if (!isAssigned || plot.assigned_at) return;
    let alive = true;
    const deadline = String(plot.deadline ?? "").slice(0, 10);
    plotPaymentsApi.listByPlot(plot.id).then((rows: any[]) => {
      const first = (rows ?? [])
        .map((r) => String(r.payment_date ?? r.created_at ?? "").slice(0, 10))
        .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
        .sort()[0];
      const guess = [first, deadline].filter((d) => d && /^\d{4}-\d{2}-\d{2}$/.test(d)).sort()[0];
      if (alive && guess) setAssignedAt((cur) => cur || (guess > todayKE() ? todayKE() : guess));
    }).catch(() => {
      if (alive && /^\d{4}-\d{2}-\d{2}$/.test(deadline)) setAssignedAt((cur) => cur || (deadline > todayKE() ? todayKE() : deadline));
    });
    return () => { alive = false; };
  }, [plot.id]);
  const hasBalance = Number(plot.price) - Number(plot.paid_amount ?? 0) > 0;
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");
  const [confirmUnassign, setConfirmUnassign] = useState<{ count: number; amount: number } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const list = assignTo === "shareholder" ? shareholders : clients;

  const save = async () => {
    if (!plotName.trim()) { setErr("Plot name is required."); return; }
    const price = parseFloat(plotPrice);
    if (!Number.isFinite(price) || price <= 0) { setErr("Plot price must be greater than zero."); return; }
    let minimum = 0;
    if (isAssigned) {
      if (!memberId) { setErr("Please select a member."); return; }
      minimum = parseFloat(minMonthly);
      // Only required while there is still a balance to pay.
      if (hasBalance && (!Number.isFinite(minimum) || minimum <= 0)) { setErr("Minimum payment per month must be greater than zero."); return; }
    }
    setSaving(true); setErr("");
    try {
      await plotsApi.update(plot.id, { plot_number: plotName.trim(), size: parseFloat(size) || 0, price });
      if (isAssigned) {
        await plotsApi.assign(plot.id, {
          assigned_to_id: memberId as number, assigned_to_type: assignTo, payment_mode: payMode,
          loan_duration_months: duration ? Number(duration) : undefined,
          interest_type: payMode === "installment" ? intType : undefined,
          interest_amount: payMode === "installment" && intAmount ? parseFloat(intAmount) : undefined,
          min_monthly_payment: Number.isFinite(minimum) && minimum > 0 ? minimum : undefined,
          deadline: deadlineDay ? deadlineDateFor(Number(deadlineDay), assignedAt || plot.deadline || todayKE()) : undefined,
          assigned_at: assignedAt || undefined, contract_expiry: expiryValue, price,
        });
        // New owner? Send the plot-assigned SMS.
        if (memberId !== plot.assigned_to_id || assignTo !== plot.assigned_to_type) {
          const m = list.find((x) => x.id === memberId);
          if (m?.phone) sendSms(m.phone, smsTemplates.plotAssigned(m.name, plotName.trim(), projectName, `KES ${price.toLocaleString()}`), SMS_TRIGGERS.plotAssigned).catch(() => {});
        }
      }
      logActivity({ category: "plot", action: "update", description: `Plot ${plotName.trim()} updated${projectName ? ` in project "${projectName}"` : ""}`, meta: { plot_id: plot.id } });
      await onSaved();
      onClose();
    } catch (e: any) { setErr(e.message ?? "Could not save."); }
    finally { setSaving(false); }
  };

  const askUnassign = async () => {
    setErr("");
    const { data } = await supabase.from("plot_payments").select("amount").eq("plot_id", plot.id);
    setConfirmUnassign({ count: (data ?? []).length, amount: (data ?? []).reduce((t: number, r: any) => t + Number(r.amount), 0) });
  };
  const doUnassign = async () => {
    setSaving(true); setErr("");
    try {
      const removed = await plotsApi.unassignAndClearPayments(plot.id);
      logActivity({ category: "plot", action: "update", description: `Plot ${plot.plot_number} unassigned and cleared — ${removed.payments} payment(s) of KES ${removed.amount.toLocaleString()} deleted`, meta: { plot_id: plot.id, ...removed } });
      setConfirmUnassign(null);
      await onSaved();
      onClose();
    } catch (e: any) { setErr(e.message ?? "Could not unassign."); setConfirmUnassign(null); }
    finally { setSaving(false); }
  };

  const field = "w-full mt-1 border rounded-xl px-3 py-2.5 text-sm focus:outline-none";
  const pick = (on: boolean) => on ? { borderColor: "#1e2d4a", color: "#1e2d4a", background: "#f0f4ff" } : { borderColor: "#e2e8f0", color: "#64748b" };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden flex flex-col max-h-[92vh]">
        <div className="flex items-center justify-between px-6 py-4 border-b" style={{ borderColor: "var(--border)" }}>
          <div>
            <h2 className="font-bold text-base" style={{ color: "#1a202c" }}>Edit Plot {plot.plot_number}</h2>
            <p className="text-xs text-gray-400">{projectName ? `${projectName} · ` : ""}{isAssigned ? "Plot details & assignment" : "Plot details"}</p>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-gray-100"><X size={16} /></button>
        </div>
        <div className="p-6 space-y-4 overflow-y-auto">
          <p className="text-[11px] font-bold uppercase tracking-wider text-gray-900">Plot</p>
          <div className="grid grid-cols-2 gap-3">
            <div className="col-span-2"><label className="text-xs font-semibold text-gray-900">Plot Name / Number</label>
              <input value={plotName} onChange={(e) => setPlotName(e.target.value)} className={field} style={{ borderColor: "var(--border)" }} /></div>
            <div><label className="text-xs font-semibold text-gray-900">Price (KES)</label>
              <input type="number" min={1} value={plotPrice} onChange={(e) => setPlotPrice(e.target.value)} className={field} style={{ borderColor: "var(--border)" }} /></div>
            <div><label className="text-xs font-semibold text-gray-900">Size (Acres)</label>
              <input type="number" value={size} onChange={(e) => setSize(e.target.value)} className={field} style={{ borderColor: "var(--border)" }} /></div>
          </div>

          {isAssigned && (
            <>
              <p className="text-[11px] font-bold uppercase tracking-wider text-gray-900 pt-2">Assignment</p>
              <div className="grid grid-cols-2 gap-2">
                {(["shareholder", "client"] as const).map((t) => (
                  <button key={t} type="button" onClick={() => { setAssignTo(t); setMemberId(""); }}
                    className="py-2.5 rounded-xl text-sm font-semibold border-2 transition-all" style={pick(assignTo === t)}>
                    {t === "shareholder" ? `Shareholders (${shareholders.length})` : `Clients (${clients.length})`}
                  </button>
                ))}
              </div>
              <select value={memberId} onChange={(e) => setMemberId(e.target.value ? parseInt(e.target.value) : "")} className={field} style={{ borderColor: "var(--border)" }}>
                <option value="">Choose a member…</option>
                {list.map((m) => <option key={m.id} value={m.id}>{m.name} — {assignTo === "shareholder" ? `EW#${m.member_number}` : m.member_number}</option>)}
              </select>
              <div className="grid grid-cols-2 gap-2">
                {(["cash", "installment"] as const).map((m) => (
                  <button key={m} type="button" onClick={() => setPayMode(m)} className="py-2.5 rounded-xl text-sm font-semibold border-2 transition-all" style={pick(payMode === m)}>
                    {m === "installment" ? "Instalments" : "Cash"}
                  </button>
                ))}
              </div>
              {payMode === "installment" && (
                <div className="grid grid-cols-2 gap-3">
                  {(["fixed", "percentage"] as const).map((t) => (
                    <button key={t} type="button" onClick={() => setIntType(t)} className="py-2 rounded-xl text-xs font-semibold border-2 transition-all" style={pick(intType === t)}>
                      {t === "fixed" ? "Fixed Amount (KES)" : "Percentage (%)"}
                    </button>
                  ))}
                  <div className="col-span-2"><label className="text-xs font-semibold text-gray-900">{intType === "fixed" ? "Interest Amount (KES)" : "Interest Rate (%)"}</label>
                    <input type="number" value={intAmount} onChange={(e) => setIntAmount(e.target.value)} className={field} style={{ borderColor: "var(--border)" }} /></div>
                </div>
              )}
              <div><label className="text-xs font-semibold text-gray-900">Minimum Payment Per Month (KES) {hasBalance && <span className="text-red-500">*</span>}</label>
                <input type="number" min={1} value={minMonthly} onChange={(e) => setMinMonthly(e.target.value)} placeholder="e.g. 10000" className={field} style={{ borderColor: "var(--border)" }} /></div>
              <PlotTermsFields assignedAt={assignedAt} setAssignedAt={setAssignedAt}
                deadlineDay={deadlineDay} setDeadlineDay={setDeadlineDay} duration={duration} setDuration={setDuration}
                expiryOverride={expiryOverride} setExpiryOverride={setExpiryOverride} allowEmpty />
              {termsEstimated && (
                <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                  Assigning date / duration weren't saved for this plot, so they've been filled in from its payments and minimum. Check them and Save Changes to keep them.
                </p>
              )}
            </>
          )}
          {err && <p className="text-xs text-red-500">{err}</p>}

          {(isAssigned || onDelete) && (
            <div className="rounded-xl border p-3 space-y-2" style={{ borderColor: "#fecaca", background: "#fff7f7" }}>
              <p className="text-[11px] font-bold uppercase tracking-wider text-red-500">Danger zone</p>
              {isAssigned && (
                <button type="button" onClick={askUnassign} disabled={saving}
                  className="w-full py-2.5 rounded-xl text-sm font-bold border border-red-200 text-red-600 bg-white hover:bg-red-50 disabled:opacity-60">
                  Unassign plot &amp; delete all its payments
                </button>
              )}
              {onDelete && (
                <button type="button" onClick={() => setConfirmDelete(true)} disabled={saving}
                  className="w-full py-2.5 rounded-xl text-sm font-bold border border-red-200 text-red-600 bg-white hover:bg-red-50 disabled:opacity-60">
                  Delete plot
                </button>
              )}
            </div>
          )}
        </div>
        <div className="px-6 py-4 border-t flex gap-2" style={{ borderColor: "var(--border)" }}>
          <button onClick={onClose} className="flex-1 py-3 rounded-xl text-sm font-semibold border" style={{ borderColor: "var(--border)", color: "#64748b" }}>Cancel</button>
          <button onClick={save} disabled={saving} className="flex-1 py-3 rounded-xl text-sm font-bold text-white disabled:opacity-60" style={{ background: "#1e2d4a" }}>
            {saving ? "Saving…" : "Save Changes"}
          </button>
        </div>
      </div>

      {confirmUnassign && (
        <ConfirmModal
          title={`Unassign plot ${plot.plot_number}?`}
          message={<>This <strong>permanently deletes all {confirmUnassign.count} payment record{confirmUnassign.count === 1 ? "" : "s"} ({fmtKESFull(confirmUnassign.amount)})</strong> for this plot, removes the owner and any co-owners, and makes the plot available for a new client. This cannot be undone.</>}
          confirmLabel="Unassign & delete payments"
          busy={saving}
          onCancel={() => setConfirmUnassign(null)}
          onConfirm={doUnassign}
        />
      )}
      {confirmDelete && onDelete && (
        <ConfirmModal
          title={`Delete plot ${plot.plot_number}?`}
          message="This permanently deletes the plot and all its payment records. This cannot be undone."
          confirmLabel="Delete plot"
          busy={saving}
          onCancel={() => setConfirmDelete(false)}
          onConfirm={async () => { setSaving(true); try { await onDelete(); setConfirmDelete(false); onClose(); } catch (e: any) { setErr(e.message ?? "Could not delete."); } finally { setSaving(false); } }}
        />
      )}
    </div>
  );
}

// ─── Plot Card (used on the Projects page AND on member/client pages) ────────
// Actions are shared between the project and member plot views.
export function PlotCard({
  plot, projectName, isAdmin, canViewDocs = false, shareholders, clients, coOwners: coOwnersProp,
  showLinks = false, highlight = false, cardRef, onChanged, onDelete,
}: {
  plot: Plot & { project?: Project };
  projectName?: string;
  isAdmin: boolean;
  canViewDocs?: boolean;
  shareholders?: DirMember[];
  clients?: DirMember[];
  coOwners?: PlotCoOwner[];
  /** Link the plot number and project name (used outside the Projects page). */
  showLinks?: boolean;
  highlight?: boolean;
  cardRef?: (el: HTMLDivElement | null) => void;
  onChanged: () => void | Promise<void>;
  onDelete?: () => Promise<void>;
}) {
  const dir = useDirectory(shareholders, clients);
  const pName = projectName ?? (plot.project as any)?.project_name ?? "";
  const projectId = (plot as any).project_id ?? (plot.project as any)?.id;
  const price = Number(plot.price);
  const paid = Number(plot.paid_amount);
  const due = Math.max(0, price - paid);
  const pct = price > 0 ? Math.min(100, Math.round((paid / price) * 100)) : 0;
  const isAssigned = ["assigned", "sold"].includes(String(plot.status)) && !!plot.assigned_to_id;
  const ownerType = plot.assigned_to_type;
  const owner = ownerType === "client"
    ? dir.clients.find((c) => c.id === plot.assigned_to_id)
    : dir.shareholders.find((s) => s.id === plot.assigned_to_id);
  const ownerName = owner?.name ?? (plot as any).shareholder?.name ?? (plot as any).client?.name ?? "—";
  const ownerNo = owner ? (ownerType === "client" ? String(owner.member_number ?? "") : `EW#${owner.member_number}`) : "";

  const [loadedCo, setLoadedCo] = useState<PlotCoOwner[]>([]);
  const loadCo = useCallback(() => {
    if (coOwnersProp) return;
    plotCoOwnersApi.listByPlot(plot.id).then((d) => setLoadedCo(d as any)).catch(() => setLoadedCo([]));
  }, [plot.id, coOwnersProp]);
  useEffect(() => { loadCo(); }, [loadCo]);
  const coOwners = coOwnersProp ?? loadedCo;
  const coLabel = (co: PlotCoOwner) => {
    const list = co.member_type === "client" ? dir.clients : dir.shareholders;
    const m = list.find((x) => x.id === co.member_id) ?? (co as any).member;
    const num = m?.member_number != null ? (co.member_type === "client" ? String(m.member_number) : `EW#${m.member_number}`) : `#${co.member_id}`;
    return { num, name: m?.name ?? `Member #${co.member_id}`, type: co.member_type === "client" ? "Client" : "Shareholder" };
  };

  const [coOpen, setCoOpen] = useState(false);
  const [paymentsOpen, setPaymentsOpen] = useState(false);
  const [paymentsKey, setPaymentsKey] = useState(0);
  const [actionsOpen, setActionsOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [assignOpen, setAssignOpen] = useState(false);
  const [transferOpen, setTransferOpen] = useState(false);
  const [payOpen, setPayOpen] = useState(false);
  const [coOwnOpen, setCoOwnOpen] = useState(false);
  const [docsOpen, setDocsOpen] = useState(false);

  const changed = async () => { await onChanged(); loadCo(); setPaymentsKey((k) => k + 1); };

  const typeBadge = (t: string | null | undefined) => (
    <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full flex-shrink-0"
      style={t === "client" ? { background: "#fef3c7", color: "#b45309" } : { background: "#eff6ff", color: "#2563eb" }}>
      {t === "client" ? "Client" : "Shareholder"}
    </span>
  );
  const actionItem = "min-h-10 flex items-center justify-center gap-1.5 border-r border-b text-[11px] font-bold hover:brightness-95";

  return (
    <div ref={cardRef} className="rounded-xl border overflow-hidden transition-all duration-700"
      style={{ borderColor: highlight ? "#6366f1" : "#00c8bf", background: isAssigned ? "#fafafe" : "#fafafa", boxShadow: highlight ? "0 0 0 3px rgba(99,102,241,0.25)" : undefined }}>
      <div className="p-3 space-y-1.5">
        <div className="flex items-start justify-between gap-2">
          <div className="flex-1 min-w-0">
            <p className="font-bold text-sm truncate flex items-center gap-1 flex-wrap" style={{ color: "#1a202c" }}>
              {showLinks
                ? <PlotLink projectId={projectId} plotId={plot.id} className="text-indigo-600">Plot {plot.plot_number}</PlotLink>
                : <span>{plot.plot_number}</span>}
              {showLinks && pName && (
                <>
                  <span className="text-gray-300 font-normal">/</span>
                  <ProjectLink projectId={projectId} className="text-green-600">{pName}</ProjectLink>
                </>
              )}
            </p>
            {showLinks && (plot.project as any)?.location && <p className="text-[10px] text-gray-400 uppercase">{(plot.project as any).location}</p>}
            <p className="text-[#050505] text-[12px]">{plot.size ? `${plot.size} ac · ` : ""}{fmtKESFull(price)}</p>
          </div>
          <span className={`font-bold px-2 py-0.5 rounded-full flex-shrink-0 ${isAssigned ? "bg-indigo-50 text-indigo-600" : "bg-green-500 text-black"} text-[11px]`}>
            {isAssigned ? "Assigned" : "Available"}
          </span>
        </div>

        {isAssigned && (
          <>
            {coOwners.length > 0 ? (
              <button type="button" onClick={() => setCoOpen((o) => !o)}
                className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold transition-colors"
                style={{ background: "#eff6ff", color: "#2563eb" }}>
                <Users size={11} /> Multiple ({coOwners.length + 1})
                <ChevronDown size={11} className={`transition-transform ${coOpen ? "rotate-180" : ""}`} />
              </button>
            ) : (
              <p className="font-medium text-[13px] flex items-center gap-1.5 flex-wrap" style={{ color: "#374151" }}>
                <MemberLink type={ownerType} name={ownerName === "—" ? null : ownerName}>{ownerName}</MemberLink>
                {typeBadge(ownerType)}
              </p>
            )}
            {coOwners.length > 0 && coOpen && (
              <div className="rounded-xl border overflow-hidden mt-1" style={{ borderColor: "#dbeafe" }}>
                <div className="flex items-center gap-2 px-3 py-2 bg-blue-50 border-b" style={{ borderColor: "#dbeafe" }}>
                  <span className="text-[10px] font-bold text-indigo-500 w-16 shrink-0">{ownerNo}</span>
                  <span className="text-xs font-semibold flex-1 truncate" style={{ color: "#1a202c" }}><MemberLink type={ownerType} name={ownerName === "—" ? null : ownerName}>{ownerName}</MemberLink></span>
                  {typeBadge(ownerType)}
                  <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-green-100 text-green-700">Primary</span>
                </div>
                {coOwners.map((co) => {
                  const m = coLabel(co);
                  return (
                    <div key={co.id} className="flex items-center gap-2 px-3 py-2 border-b last:border-b-0" style={{ borderColor: "#dbeafe" }}>
                      <span className="text-[10px] font-bold text-indigo-500 w-16 shrink-0">{m.num}</span>
                      <span className="text-xs font-semibold flex-1 truncate" style={{ color: "#1a202c" }}><MemberLink type={co.member_type} name={m.name} /></span>
                      {typeBadge(co.member_type)}
                    </div>
                  );
                })}
              </div>
            )}
            <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[10px]">
              {plot.min_monthly_payment != null && Number(plot.min_monthly_payment) > 0 && (
                <span className="font-semibold text-indigo-600">Min/month: {fmtKESFull(Number(plot.min_monthly_payment))}</span>
              )}
              {plot.deadline && <span className="font-semibold text-orange-600">Due {ordinalDay(Number(plot.deadline.split("-")[2] ?? 0))} monthly</span>}
              <span className="font-semibold text-gray-500">{plot.payment_mode === "installment" ? "Instalments" : "Cash"}{plot.loan_duration_months ? ` · ${plot.loan_duration_months} months` : ""}</span>
              {plot.contract_expiry || (plot.assigned_at && plot.loan_duration_months) ? (
                <span className="font-semibold text-gray-500">Expires {fmtDMY(String(plot.contract_expiry ?? "").slice(0, 10) || addMonthsISO(String(plot.assigned_at).slice(0, 10), Number(plot.loan_duration_months)))}</span>
              ) : null}
            </div>
            <div className="h-1 rounded-full overflow-hidden" style={{ background: "#e2e8f0" }}>
              <div className="h-full rounded-full" style={{ width: `${pct}%`, background: "#22c55e" }} />
            </div>
            <p className="text-[10px] text-[#0d0d0d] font-bold">
              Paid: {fmtKESFull(paid)} · Due: {fmtKESFull(due)} · {pct}%
            </p>
          </>
        )}
      </div>

      {(isAdmin || canViewDocs) && (
        <div className="border-t" style={{ borderColor: "#e2e8f0" }}>
          <button type="button" onClick={() => setActionsOpen((open) => !open)} aria-expanded={actionsOpen}
            className="w-full min-h-9 flex items-center justify-center gap-1.5 text-xs font-bold hover:bg-gray-50"
            style={{ color: "#475569" }}>
            <List size={12} /> Actions
            <ChevronDown size={12} className={`transition-transform ${actionsOpen ? "rotate-180" : ""}`} />
          </button>
          {actionsOpen && (
            <div className="grid grid-cols-2 border-t" style={{ borderColor: "#e2e8f0" }}>
              {isAdmin && <>
                <button type="button" onClick={() => { setActionsOpen(false); setEditOpen(true); }} className={actionItem} style={{ borderColor: "#e2e8f0", color: "#64748b", background: "#f8fafc" }}>
                  <Edit2 size={12} /> Edit
                </button>
                <button type="button" onClick={() => { setActionsOpen(false); setPaymentsOpen((open) => !open); }} className={actionItem}
                  style={{ borderColor: "#e2e8f0", color: paymentsOpen ? "#4338ca" : "#6366f1", background: paymentsOpen ? "#e0e7ff" : "#eef2ff" }}>
                  <List size={12} /> Payments
                </button>
                {isAssigned ? (
                  <button type="button" onClick={() => { setActionsOpen(false); setPayOpen(true); }} className={actionItem} style={{ borderColor: "#e2e8f0", color: "#16a34a", background: "#f0fdf4" }}>
                    <Wallet size={12} /> Pay
                  </button>
                ) : (
                  <button type="button" onClick={() => { setActionsOpen(false); setAssignOpen(true); }} className={actionItem} style={{ borderColor: "#e2e8f0", color: "#4f46e5", background: "#eef2ff" }}>
                    <UserPlus size={12} /> Assign
                  </button>
                )}
                <button type="button" onClick={() => { setActionsOpen(false); setCoOwnOpen(true); }} className={actionItem} style={{ borderColor: "#e2e8f0", color: "#2563eb", background: "#eff6ff" }}>
                  <Users size={12} /> Co-Own
                </button>
                {isAssigned && (
                  <button type="button" onClick={() => { setActionsOpen(false); setTransferOpen(true); }} className={actionItem} style={{ borderColor: "#e2e8f0", color: "#c2410c", background: "#fff7ed" }}>
                    <ArrowRightLeft size={12} /> Transfer
                  </button>
                )}
              </>}
              {(isAdmin || canViewDocs) && (
                <button type="button" onClick={() => { setActionsOpen(false); setDocsOpen(true); }}
                  className="col-span-2 min-h-9 flex items-center gap-2 px-3 text-[11px] font-bold border-t hover:bg-gray-50"
                  style={{ color: "#6366f1", borderColor: "#e2e8f0" }}>
                  <FileText size={12} /> Plot Documents <Eye size={12} className="ml-auto" />
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {paymentsOpen && (
        <div className="border-t" style={{ borderColor: "#e2e8f0" }}>
          <PlotPaymentsPanel key={paymentsKey} plot={plot} onPay={isAssigned && isAdmin ? () => setPayOpen(true) : undefined} onRefresh={onChanged} />
        </div>
      )}

      {/* ── Modals ── */}
      {docsOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40" onClick={(e) => { if (e.target === e.currentTarget) setDocsOpen(false); }}>
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg overflow-hidden flex flex-col max-h-[85vh]">
            <div className="flex items-center justify-between px-5 py-4 border-b" style={{ borderColor: "var(--border)" }}>
              <div>
                <h2 className="font-bold text-sm" style={{ color: "#1a202c" }}>Plot Documents — {plot.plot_number}</h2>
                {pName && <p className="text-xs text-gray-400">{pName}</p>}
              </div>
              <button onClick={() => setDocsOpen(false)} className="p-1.5 rounded-lg hover:bg-gray-100"><X size={15} /></button>
            </div>
            <div className="p-5 overflow-y-auto">
              <DocumentsSection entityType="plot" entityId={plot.id} isAdmin={isAdmin} />
            </div>
          </div>
        </div>
      )}
      {editOpen && (
        <EditPlotFullModal plot={plot} projectName={pName} shareholders={dir.shareholders} clients={dir.clients}
          onClose={() => setEditOpen(false)} onSaved={changed} onDelete={onDelete} />
      )}
      {assignOpen && (
        <AssignPlotModal plot={plot} projectName={pName} shareholders={dir.shareholders as any} clients={dir.clients as any}
          onClose={() => setAssignOpen(false)}
          onUnassign={async () => {}}
          onSave={async (plotId, payload) => {
            await plotsApi.assign(plotId, payload);
            logActivity({ category: "plot", action: "update", description: `Plot ${plot.plot_number} assigned${pName ? ` in project "${pName}"` : ""}`, meta: { plot_id: plotId } });
            const m = (payload.assigned_to_type === "client" ? dir.clients : dir.shareholders).find((x) => x.id === payload.assigned_to_id);
            if (m?.phone) sendSms(m.phone, smsTemplates.plotAssigned(m.name, plot.plot_number, pName, `KES ${Number(payload.price ?? plot.price).toLocaleString()}`), SMS_TRIGGERS.plotAssigned).catch(() => {});
            await changed();
          }} />
      )}
      {transferOpen && ownerType && plot.assigned_to_id != null && (
        <TransferPlotModal plot={plot} shareholders={dir.shareholders as any} clients={dir.clients as any}
          onClose={() => setTransferOpen(false)}
          onSave={async (newOwnerId, newOwnerType) => {
            await plotsApi.transfer(plot.id, plot.assigned_to_id!, ownerType, newOwnerId, newOwnerType);
            const newOwner = (newOwnerType === "client" ? dir.clients : dir.shareholders).find((member) => member.id === newOwnerId);
            logActivity({ category: "plot", action: "update", description: `Plot ${plot.plot_number} transferred from ${ownerName} to ${newOwner?.name ?? "new owner"}${pName ? ` in project "${pName}"` : ""}; payment history and balance retained`, meta: { plot_id: plot.id, from_member_id: plot.assigned_to_id, from_member_type: ownerType, to_member_id: newOwnerId, to_member_type: newOwnerType, paid_amount: paid } });
            await changed();
          }} />
      )}
      {payOpen && (
        <PlotPaymentModal plot={plot} projectName={pName} assignedName={ownerName} memberPhone={owner?.phone} isAdmin={isAdmin}
          onClose={() => setPayOpen(false)}
          onSave={async (amount, method, ref, _viaStk, phone, extras) => {
            await recordPlotPayment({ plot, projectName: pName, ownerName, ownerPhone: owner?.phone, amount, method, ref, phone, extras });
            await changed();
          }} />
      )}
      {coOwnOpen && (
        <AddCoOwnerModal plot={plot} shareholders={dir.shareholders as any} clients={dir.clients as any}
          existingCoOwners={coOwners} onClose={() => setCoOwnOpen(false)} onDone={changed} />
      )}
    </div>
  );
}

// ─── Documents Section ────────────────────────────────────────────────────────

type DocRecord = { id: number; name: string; file_path: string; file_url: string; uploaded_at: string };

function DocumentsSection({ entityType, entityId, isAdmin }: {
  entityType: "project" | "plot";
  entityId: number;
  isAdmin: boolean;
}) {
  const table = entityType === "project" ? "project_documents" : "plot_documents";
  const fkCol = entityType === "project" ? "project_id" : "plot_id";

  const [docs, setDocs] = useState<DocRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [tableReady, setTableReady] = useState(true);
  const [docName, setDocName] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [err, setErr] = useState("");
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [confirmDoc, setConfirmDoc] = useState<DocRecord | null>(null);

  const load = async () => {
    try {
      const { data, error } = await supabase.from(table).select("*").eq(fkCol, entityId).order("uploaded_at", { ascending: false });
      if (error) {
        if (error.message?.includes("does not exist") || error.message?.includes("relation")) {
          setTableReady(false);
        }
        setDocs([]);
      } else {
        setDocs((data ?? []) as DocRecord[]);
        setTableReady(true);
      }
    } catch { setDocs([]); }
    finally { setLoading(false); }
  };

  useEffect(() => { load(); }, [entityId]);

  const handleUpload = async () => {
    if (!docName.trim()) { setErr("Enter a document name."); return; }
    if (!file) { setErr("Select a file."); return; }
    setUploading(true); setErr("");
    try {
      const ext = file.name.split(".").pop() ?? "bin";
      const path = `${entityType}/${entityId}/${Date.now()}.${ext}`;
      const { error: uploadErr } = await supabase.storage.from("documents").upload(path, file, { upsert: false });
      if (uploadErr) {
        if (uploadErr.message?.toLowerCase().includes("bucket") || uploadErr.message?.toLowerCase().includes("not found")) {
          throw new Error("__bucket_missing__");
        }
        throw new Error(uploadErr.message);
      }
      const { data: urlData } = supabase.storage.from("documents").getPublicUrl(path);
      const { error: dbErr } = await supabase.from(table).insert({ [fkCol]: entityId, name: docName.trim(), file_path: path, file_url: urlData.publicUrl });
      if (dbErr) throw new Error(dbErr.message);
      setDocName(""); setFile(null);
      await load();
    } catch (e: any) { setErr(e.message); }
    finally { setUploading(false); }
  };

  const handleDelete = async (doc: DocRecord) => {
    setDeletingId(doc.id);
    try {
      await supabase.storage.from("documents").remove([doc.file_path]);
      await supabase.from(table).delete().eq("id", doc.id);
      setDocs((prev) => prev.filter((d) => d.id !== doc.id));
    } catch { /* ignore */ }
    finally { setDeletingId(null); }
  };

  if (!tableReady && isAdmin) {
    return (
      <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 text-xs text-amber-700">
        <strong>Documents</strong> table not found. Run the SQL migration to enable document uploads.
        <pre className="mt-1.5 bg-amber-100 rounded p-2 text-[10px] overflow-x-auto whitespace-pre-wrap">
{`CREATE TABLE ${table} (
  id bigserial PRIMARY KEY,
  ${fkCol} bigint NOT NULL,
  name text NOT NULL,
  file_path text NOT NULL,
  file_url text NOT NULL,
  uploaded_at timestamptz DEFAULT now()
);`}
        </pre>
      </div>
    );
  }

  return (
    <>
    <div className="space-y-3">
      {/* Upload row — admin only */}
      {isAdmin && (
        <div className="flex flex-col sm:flex-row gap-2 items-start sm:items-center bg-gray-50 rounded-xl border p-3" style={{ borderColor: "var(--border)" }}>
          <input
            type="text" value={docName} onChange={(e) => setDocName(e.target.value)}
            placeholder="Document Name"
            className="flex-1 min-w-0 border rounded-lg px-3 py-2 text-xs focus:outline-none"
            style={{ borderColor: "var(--border)" }} />
          <label className="flex items-center gap-1.5 cursor-pointer px-3 py-2 rounded-lg border text-xs font-semibold text-indigo-600 border-indigo-200 bg-white hover:bg-indigo-50 transition-colors flex-shrink-0">
            <FileText size={12} />
            {file ? file.name.slice(0, 20) + (file.name.length > 20 ? "…" : "") : "Select File"}
            <input type="file" className="hidden" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          </label>
          <button onClick={handleUpload} disabled={uploading || !file || !docName.trim()}
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold text-white disabled:opacity-50 flex-shrink-0"
            style={{ background: "#4f46e5" }}>
            {uploading ? <Loader2 size={11} className="animate-spin" /> : <UploadCloud size={11} />}
            {uploading ? "Uploading…" : "Upload"}
          </button>
        </div>
      )}
      {err && (
        err === "__bucket_missing__" ? (
          <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 text-xs text-amber-700">
            <p className="font-bold mb-1">Storage bucket not found</p>
            <p className="mb-1.5">Create a bucket named <strong>documents</strong> in your Supabase project:</p>
            <p className="text-[10px] leading-relaxed">Supabase Dashboard → Storage → New bucket → Name: <code className="bg-amber-100 px-1 rounded">documents</code> → Public → Create</p>
          </div>
        ) : (
          <p className="text-xs text-red-500">{err}</p>
        )
      )}

      {/* Document list */}
      {loading ? (
        <div className="flex justify-center py-4"><Loader2 size={14} className="animate-spin text-gray-300" /></div>
      ) : docs.length === 0 ? (
        <p className="text-xs text-gray-400 text-center py-3 italic">
          {isAdmin ? "No documents yet. Upload one above." : "No documents uploaded."}
        </p>
      ) : (
        <div className="divide-y rounded-xl border overflow-hidden" style={{ borderColor: "var(--border)" }}>
          {docs.map((doc) => (
            <div key={doc.id} className="flex items-center gap-3 px-4 py-3 bg-white hover:bg-gray-50">
              <div className="w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0" style={{ background: "#eef2ff" }}>
                <FileText size={14} color="#6366f1" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-xs font-semibold truncate" style={{ color: "#1a202c" }}>{doc.name}</p>
                <p className="text-[10px] text-gray-400">{new Date(doc.uploaded_at).toLocaleDateString("en-KE", { day: "2-digit", month: "short", year: "numeric" })}</p>
              </div>
              <a href={doc.file_url} target="_blank" rel="noreferrer"
                className="flex items-center gap-1 px-2 py-1.5 rounded-lg text-[10px] font-bold flex-shrink-0"
                style={{ background: "#f0fdf4", color: "#16a34a" }}>
                <Download size={10} /> View
              </a>
              {isAdmin && (
                <button onClick={() => setConfirmDoc(doc)} disabled={deletingId === doc.id}
                  className="p-1.5 rounded-lg text-gray-300 hover:text-red-400 hover:bg-red-50 transition-colors flex-shrink-0 disabled:opacity-40">
                  {deletingId === doc.id ? <Loader2 size={11} className="animate-spin" /> : <Trash2 size={11} />}
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
    {confirmDoc && (
      <ConfirmModal
        title="Delete Document"
        message={<>Permanently delete <strong>{confirmDoc.name}</strong>? This cannot be undone.</>}
        confirmLabel="Delete"
        busy={deletingId === confirmDoc.id}
        onCancel={() => setConfirmDoc(null)}
        onConfirm={() => { handleDelete(confirmDoc); setConfirmDoc(null); }}
      />
    )}
    </>
  );
}

function PlotDocumentsRow({ plotId, isAdmin, canView }: { plotId: number; isAdmin: boolean; canView: boolean }) {
  const [open, setOpen] = useState(false);
  if (!canView) return null;
  return (
    <div className="border-t" style={{ borderColor: "#e2e8f0" }}>
      <button onClick={() => setOpen((v) => !v)}
        className="w-full flex items-center gap-2 px-3 py-2 text-[10px] font-bold hover:bg-gray-50 transition-colors"
        style={{ color: "#6366f1" }}>
        <FileText size={11} />
        Plot Documents
        <ChevronDown size={11} className={`ml-auto transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div className="px-3 pb-3">
          <DocumentsSection entityType="plot" entityId={plotId} isAdmin={isAdmin} />
        </div>
      )}
    </div>
  );
}

// ─── Create Project Modal ─────────────────────────────────────────────────────

function CreateProjectModal({ onClose, onSave }: {
  onClose: () => void;
  onSave: (p: Omit<Project, "id" | "created_at">) => Promise<void>;
}) {
  const [form, setForm] = useState({ project_name: "", location: "", size_acres: "", number_of_plots: "", project_cost: "", net_profit: "", date_started: "", date_completed: "" });
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const submit = async () => {
    if (!form.project_name.trim()) { setErr("Project name is required."); return; }
    if (!parseInt(form.number_of_plots)) { setErr("Number of plots is required."); return; }
    setSaving(true); setErr("");
    try {
      await onSave({
        project_name: form.project_name.trim(),
        location: form.location.trim(),
        size_acres: parseFloat(form.size_acres) || 0,
        number_of_plots: parseInt(form.number_of_plots) || 0,
        project_cost: parseFloat(form.project_cost) || 0,
        net_profit: parseFloat(form.net_profit) || 0,
        date_started: form.date_started || null,
        date_completed: form.date_completed || null,
      });
      onClose();
    } catch (e: any) { setErr(e.message); }
    finally { setSaving(false); }
  };

  const textFields = [
    { key: "project_name",    label: "Project Name",       type: "text",   placeholder: "e.g. Athi River Phase 1" },
    { key: "location",        label: "Location",           type: "text",   placeholder: "e.g. Athi River, Machakos" },
    { key: "size_acres",      label: "Size (Acres)",       type: "number", placeholder: "e.g. 5.5" },
    { key: "number_of_plots", label: "Number of Plots",    type: "number", placeholder: "e.g. 20" },
    { key: "project_cost",    label: "Project Cost (KES)", type: "number", placeholder: "e.g. 3000000" },
    { key: "net_profit",      label: "Net Profit (KES)",   type: "number", placeholder: "e.g. 500000" },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b" style={{ borderColor: "var(--border)" }}>
          <h2 className="font-bold text-base" style={{ color: "#1a202c" }}>New Project</h2>
          <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-gray-100"><X size={16} /></button>
        </div>
        <div className="p-6 space-y-3 overflow-y-auto max-h-[75vh]">
          {textFields.map((f) => (
            <div key={f.key}>
              <label className="text-xs font-semibold text-gray-600 block mb-1">{f.label}</label>
              <input type={f.type} value={(form as any)[f.key]} onChange={set(f.key)} placeholder={f.placeholder}
                className="w-full border rounded-xl px-3 py-2.5 text-sm focus:outline-none"
                style={{ borderColor: "var(--border)" }} />
            </div>
          ))}
          {/* Date fields */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-semibold text-gray-600 block mb-1">Date Started</label>
              <input type="date" value={form.date_started} onChange={set("date_started")}
                className="w-full border rounded-xl px-3 py-2.5 text-sm focus:outline-none"
                style={{ borderColor: "var(--border)" }} />
            </div>
            <div>
              <label className="text-xs font-semibold text-gray-600 block mb-1">
                Date Completed <span className="font-normal text-gray-400">(optional)</span>
              </label>
              <input type="date" value={form.date_completed} onChange={set("date_completed")}
                className="w-full border rounded-xl px-3 py-2.5 text-sm focus:outline-none"
                style={{ borderColor: "var(--border)" }} />
            </div>
          </div>
          <div className="flex items-center gap-2 bg-blue-50 rounded-lg px-3 py-2">
            <span className="text-xs font-semibold" style={{ color: form.date_completed ? "#16a34a" : "#2563eb" }}>
              {form.date_completed ? "✅ Will be marked Completed" : "🔵 Will be marked Active"}
            </span>
          </div>
          {err && <p className="text-xs text-red-500">{err}</p>}
          <p className="text-xs text-gray-400 bg-gray-50 rounded-lg px-3 py-2">
            Plots auto-created as <strong>ProjectName-Plot1</strong>, <strong>ProjectName-Plot2</strong>…
          </p>
        </div>
        <div className="px-6 py-4 border-t" style={{ borderColor: "var(--border)" }}>
          <button onClick={submit} disabled={saving}
            className="w-full py-3 rounded-xl text-sm font-bold text-white disabled:opacity-60"
            style={{ background: "#22c55e" }}>
            {saving ? "Creating…" : "Create Project + Generate Plots"}
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── Edit Project Modal ───────────────────────────────────────────────────────

function EditProjectModal({ project, onClose, onSave }: {
  project: Project;
  onClose: () => void;
  onSave: (p: Partial<Omit<Project, "id" | "created_at">>) => Promise<void>;
}) {
  const [form, setForm] = useState({
    project_name: project.project_name,
    location: project.location,
    size_acres: String(project.size_acres),
    number_of_plots: String(project.number_of_plots ?? ""),
    project_cost: String(project.project_cost),
    net_profit: String(project.net_profit),
    date_started: project.date_started ?? "",
    date_completed: project.date_completed ?? "",
  });
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const submit = async () => {
    if (!form.project_name.trim()) { setErr("Project name is required."); return; }
    setSaving(true); setErr("");
    try {
      await onSave({
        project_name: form.project_name.trim(),
        location: form.location.trim(),
        size_acres: parseFloat(form.size_acres) || 0,
        number_of_plots: parseInt(form.number_of_plots) || 0,
        project_cost: parseFloat(form.project_cost) || 0,
        net_profit: parseFloat(form.net_profit) || 0,
        date_started: form.date_started || null,
        date_completed: form.date_completed || null,
      });
      onClose();
    } catch (e: any) { setErr(e.message); }
    finally { setSaving(false); }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b" style={{ borderColor: "var(--border)" }}>
          <h2 className="font-bold text-base" style={{ color: "#1a202c" }}>Edit Project</h2>
          <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-gray-100"><X size={16} /></button>
        </div>
        <div className="p-6 space-y-3 overflow-y-auto max-h-[75vh]">
          {[
            { key: "project_name",    label: "Project Name",       type: "text"   },
            { key: "location",        label: "Location",           type: "text"   },
            { key: "size_acres",      label: "Size (Acres)",       type: "number" },
            { key: "number_of_plots", label: "Number of Plots",    type: "number" },
            { key: "project_cost",    label: "Project Cost (KES)", type: "number" },
            { key: "net_profit",      label: "Net Profit (KES)",   type: "number" },
          ].map((f) => (
            <div key={f.key}>
              <label className="text-xs font-semibold text-gray-600 block mb-1">{f.label}</label>
              <input type={f.type} value={(form as any)[f.key]} onChange={set(f.key)}
                className="w-full border rounded-xl px-3 py-2.5 text-sm focus:outline-none"
                style={{ borderColor: "var(--border)" }} />
            </div>
          ))}
          {/* Date fields */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-semibold text-gray-600 block mb-1">Date Started</label>
              <input type="date" value={form.date_started} onChange={set("date_started")}
                className="w-full border rounded-xl px-3 py-2.5 text-sm focus:outline-none"
                style={{ borderColor: "var(--border)" }} />
            </div>
            <div>
              <label className="text-xs font-semibold text-gray-600 block mb-1">
                Date Completed <span className="font-normal text-gray-400">(optional)</span>
              </label>
              <input type="date" value={form.date_completed} onChange={set("date_completed")}
                className="w-full border rounded-xl px-3 py-2.5 text-sm focus:outline-none"
                style={{ borderColor: "var(--border)" }} />
            </div>
          </div>
          <div className="flex items-center gap-2 bg-blue-50 rounded-lg px-3 py-2">
            <span className="text-xs font-semibold" style={{ color: form.date_completed ? "#16a34a" : "#2563eb" }}>
              {form.date_completed ? "✅ Will be marked Completed" : "🔵 Will be marked Active"}
            </span>
          </div>
          {err && <p className="text-xs text-red-500">{err}</p>}
        </div>
        <div className="px-6 py-4 border-t flex gap-3" style={{ borderColor: "var(--border)" }}>
          <button onClick={onClose} className="flex-1 py-3 rounded-xl text-sm font-bold border" style={{ borderColor: "var(--border)", color: "#64748b" }}>Cancel</button>
          <button onClick={submit} disabled={saving}
            className="flex-1 py-3 rounded-xl text-sm font-bold text-white disabled:opacity-60"
            style={{ background: "#1e2d4a" }}>
            {saving ? "Saving…" : "Save Changes"}
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── Edit Plot Modal ──────────────────────────────────────────────────────────

function EditPlotModal({ plot, onClose, onSave }: {
  plot: Plot;
  onClose: () => void;
  onSave: (data: { plot_number: string; price: number; size: number }) => Promise<void>;
}) {
  const [form, setForm] = useState({
    plot_number: plot.plot_number,
    price: String(plot.price),
    size: String(plot.size),
  });
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");

  const submit = async () => {
    if (!form.plot_number.trim()) { setErr("Plot name is required."); return; }
    setSaving(true); setErr("");
    try {
      await onSave({ plot_number: form.plot_number.trim(), price: parseFloat(form.price) || 0, size: parseFloat(form.size) || 0 });
      onClose();
    } catch (e: any) { setErr(e.message); }
    finally { setSaving(false); }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b" style={{ borderColor: "var(--border)" }}>
          <h2 className="font-bold text-sm" style={{ color: "#1a202c" }}>Edit Plot</h2>
          <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-gray-100"><X size={15} /></button>
        </div>
        <div className="p-5 space-y-3">
          {[
            { key: "plot_number", label: "Plot Name", type: "text" },
            { key: "price",       label: "Price (KES)", type: "number" },
            { key: "size",        label: "Size (Acres)", type: "number" },
          ].map((f) => (
            <div key={f.key}>
              <label className="text-xs font-semibold text-gray-600 block mb-1">{f.label}</label>
              <input type={f.type} value={(form as any)[f.key]}
                onChange={(e) => setForm((p) => ({ ...p, [f.key]: e.target.value }))}
                className="w-full border rounded-xl px-3 py-2.5 text-sm focus:outline-none"
                style={{ borderColor: "var(--border)" }} />
            </div>
          ))}
          {err && <p className="text-xs text-red-500">{err}</p>}
        </div>
        <div className="px-5 pb-5 flex gap-2">
          <button onClick={onClose} className="flex-1 py-2.5 rounded-xl text-sm font-semibold border" style={{ borderColor: "var(--border)", color: "#64748b" }}>Cancel</button>
          <button onClick={submit} disabled={saving}
            className="flex-1 py-2.5 rounded-xl text-sm font-bold text-white disabled:opacity-60"
            style={{ background: "#1e2d4a" }}>
            {saving ? "Saving…" : "Save"}
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── Enroll Members Modal ─────────────────────────────────────────────────────

function EnrollMembersModal({ project, shareholders, enrolled, onClose, onDone }: {
  project: Project;
  shareholders: Shareholder[];
  enrolled: any[];
  onClose: () => void;
  onDone: () => Promise<void>;
}) {
  const enrolledIds = new Set(enrolled.map((e) => e.shareholder_id));
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState("");
  const [err, setErr] = useState("");

  const filtered = shareholders.filter(
    (s) => !enrolledIds.has(s.id) && (!search || s.name.toLowerCase().includes(search.toLowerCase()))
  );

  const toggle = (id: number) => setSelected((prev) => {
    const next = new Set(prev);
    next.has(id) ? next.delete(id) : next.add(id);
    return next;
  });

  const submit = async () => {
    if (!selected.size) return;
    setSaving(true); setErr("");
    try {
      await Promise.all([...selected].map((id) => projectsApi.enrollShareholder(project.id, id)));
      logActivity({ category: "project", action: "update", description: `${selected.size} shareholder${selected.size !== 1 ? "s" : ""} enrolled in project "${project.project_name}"`, meta: { project_id: project.id, count: selected.size } });
      await onDone();
      onClose();
    } catch (e: any) {
      setErr(e?.message ?? "Enrollment failed. Check your database connection.");
    } finally { setSaving(false); }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden flex flex-col max-h-[85vh]">
        <div className="flex items-center justify-between px-6 py-4 border-b flex-shrink-0" style={{ borderColor: "var(--border)" }}>
          <div>
            <h2 className="font-bold text-base" style={{ color: "#1a202c" }}>Enroll Members</h2>
            <p className="text-xs text-gray-400">Select shareholders to enroll in {project.project_name}</p>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-gray-100"><X size={16} /></button>
        </div>
        <div className="px-4 pt-3 flex-shrink-0 space-y-2">
          <div className="relative">
            <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search shareholders…"
              className="w-full pl-8 pr-3 py-2 border rounded-xl text-xs focus:outline-none"
              style={{ borderColor: "var(--border)" }} />
          </div>
          {filtered.length > 0 && (
            <label className="flex items-center gap-2 px-1 cursor-pointer select-none">
              <input type="checkbox"
                className="w-4 h-4 rounded accent-indigo-600"
                checked={filtered.every((s) => selected.has(s.id))}
                onChange={() => {
                  const allSelected = filtered.every((s) => selected.has(s.id));
                  setSelected((prev) => {
                    const next = new Set(prev);
                    filtered.forEach((s) => allSelected ? next.delete(s.id) : next.add(s.id));
                    return next;
                  });
                }}
              />
              <span className="text-xs font-semibold text-gray-500">
                {filtered.every((s) => selected.has(s.id)) ? "Deselect All" : "Select All"}
                <span className="ml-1 text-gray-400 font-normal">({filtered.length})</span>
              </span>
            </label>
          )}
        </div>
        <div className="flex-1 overflow-y-auto px-4 py-3 pb-24 md:pb-3 space-y-1">
          {filtered.length === 0 ? (
            <p className="text-xs text-gray-400 text-center py-4">
              {search ? "No matches" : "All shareholders already enrolled"}
            </p>
          ) : filtered.map((s) => (
            <label key={s.id} className="flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-gray-50 cursor-pointer">
              <input type="checkbox" checked={selected.has(s.id)} onChange={() => toggle(s.id)}
                className="w-4 h-4 rounded accent-indigo-600" />
              <div className="w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold text-white flex-shrink-0"
                style={{ background: s.avatar_color || "#6366f1" }}>
                {s.name.split(" ").map((w: string) => w[0]).slice(0, 2).join("").toUpperCase()}
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold truncate" style={{ color: "#1a202c" }}>{s.name}</p>
                <p className="text-[10px] text-gray-400">EW#{s.member_number}</p>
              </div>
            </label>
          ))}
        </div>
        <div className="px-6 py-4 border-t flex-shrink-0 space-y-2" style={{ borderColor: "var(--border)" }}>
          {err && (
            <div className="flex items-start gap-2 bg-red-50 border border-red-200 rounded-xl px-3 py-2">
              <AlertCircle size={14} className="text-red-500 flex-shrink-0 mt-0.5" />
              <p className="text-xs text-red-600">{err}</p>
            </div>
          )}
          <button onClick={submit} disabled={saving || !selected.size}
            className="w-full py-3 rounded-xl text-sm font-bold text-white disabled:opacity-50"
            style={{ background: "#22c55e" }}>
            {saving ? "Enrolling…" : `Enroll ${selected.size} Member${selected.size !== 1 ? "s" : ""}`}
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── Edit Distribution Modal ──────────────────────────────────────────────────

function EditDistributionModal({ dist, onClose, onSave }: {
  dist: ProfitDistribution;
  onClose: () => void;
  onSave: (patch: { amount?: number; distributed_at?: string; notes?: string }) => Promise<void>;
}) {
  const [amount, setAmount] = useState(String(dist.amount));
  const [date, setDate] = useState(String(dist.distributed_at).split("T")[0]);
  const [notes, setNotes] = useState(dist.notes ?? "");
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");
  const inp = "w-full border rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-200";

  const name = dist.shareholder?.name ?? dist.investor?.name ?? "—";
  const memberNum = dist.shareholder?.member_number ?? dist.investor?.member_number;

  const save = async () => {
    if (!amount || isNaN(Number(amount)) || Number(amount) <= 0) { setErr("Enter a valid amount"); return; }
    setSaving(true); setErr("");
    try {
      await onSave({ amount: Number(amount), distributed_at: date || undefined, notes: notes.trim() || undefined });
    } catch (e: any) { setErr(e.message); setSaving(false); }
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/50">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b" style={{ background: "#f0fdf4", borderColor: "#bbf7d0" }}>
          <div>
            <p className="font-bold text-sm" style={{ color: "#166534" }}>Edit Distribution</p>
            <p className="text-xs text-gray-500">{name}{memberNum ? ` · #${memberNum}` : ""}</p>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-full hover:bg-green-100 text-green-600"><X size={15} /></button>
        </div>
        <div className="p-5 space-y-3">
          <div>
            <label className="text-xs font-semibold text-gray-500 block mb-1">Amount (KES)</label>
            <input type="number" min="1" className={inp} style={{ borderColor: "var(--border)" }}
              value={amount} onChange={(e) => setAmount(e.target.value)} />
          </div>
          <div>
            <label className="text-xs font-semibold text-gray-500 block mb-1">Distribution Date</label>
            <input type="date" className={inp} style={{ borderColor: "var(--border)" }}
              value={date} onChange={(e) => setDate(e.target.value)} />
          </div>
          <div>
            <label className="text-xs font-semibold text-gray-500 block mb-1">Notes</label>
            <input className={inp} style={{ borderColor: "var(--border)" }}
              value={notes} onChange={(e) => setNotes(e.target.value)}
              placeholder="Optional notes…" />
          </div>
          {err && <p className="text-xs text-red-500 bg-red-50 rounded-lg px-3 py-2">{err}</p>}
          <div className="flex gap-2 pt-1">
            <button onClick={onClose}
              className="flex-1 py-2.5 rounded-xl border text-sm font-semibold text-gray-500 hover:bg-gray-50"
              style={{ borderColor: "var(--border)" }}>Cancel</button>
            <button onClick={save} disabled={saving}
              className="flex-1 py-2.5 rounded-xl text-sm font-bold text-white flex items-center justify-center gap-2 disabled:opacity-50"
              style={{ background: "#22c55e" }}>
              {saving ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle2 size={14} />}
              Save Changes
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

// ─── Distribute Profit Modal ──────────────────────────────────────────────────

function DistributeProfitModal({ project, enrolled, investors, distributions, onClose, onDone }: {
  project: Project;
  enrolled: any[];
  investors: any[];
  distributions: ProfitDistribution[];
  onClose: () => void;
  onDone: () => void;
}) {
  const totalDistributed = distributions.reduce((s, d) => s + Number(d.amount), 0);
  const netProfit = Number(project.net_profit);

  const today = new Date().toISOString().split("T")[0];

  // Existing allocation per row key: summed amount + most recent date.
  const existingByKey = useMemo(() => {
    const map: Record<string, { amount: number; date: string }> = {};
    for (const d of distributions) {
      const key = d.investor_id ? `inv_${d.investor_id}` : d.shareholder_id ? `sh_${d.shareholder_id}` : null;
      if (!key) continue;
      const date = String(d.distributed_at ?? "").slice(0, 10);
      const cur = map[key] ?? { amount: 0, date: "" };
      map[key] = { amount: cur.amount + Number(d.amount), date: date > cur.date ? date : cur.date };
    }
    return map;
  }, [distributions]);

  const rowKeys = useMemo(() => [
    ...enrolled.map((e) => `sh_${e.shareholder_id}`),
    ...investors.map((inv) => `inv_${inv.investor_id}`),
  ], [enrolled, investors]);

  // Allocations for people no longer listed in the modal still count toward the profit cap.
  const otherDistributed = useMemo(() => Object.entries(existingByKey)
    .filter(([key]) => !rowKeys.includes(key))
    .reduce((s, [, v]) => s + v.amount, 0), [existingByKey, rowKeys]);

  const [masterDate, setMasterDate] = useState(today);
  const [notes, setNotes] = useState("");
  const [amounts, setAmounts] = useState<Record<string, string>>(() => {
    const init: Record<string, string> = {};
    rowKeys.forEach((key) => { init[key] = existingByKey[key] ? String(existingByKey[key].amount) : ""; });
    return init;
  });
  const [rowDates, setRowDates] = useState<Record<string, string>>(() => {
    const init: Record<string, string> = {};
    rowKeys.forEach((key) => { init[key] = existingByKey[key]?.date || today; });
    return init;
  });
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");

  // Fills every row's date in the form; nothing is saved until the user clicks Save.
  const applyMasterDate = () => {
    if (!masterDate) return;
    setErr("");
    setRowDates((prev) => {
      const next = { ...prev };
      Object.keys(next).forEach((k) => { next[k] = masterDate; });
      return next;
    });
  };

  const totalEntering = rowKeys.reduce((s, key) => s + (parseFloat(amounts[key] || "0") || 0), 0);
  const totalAfterSave = totalEntering + otherDistributed;
  const remaining = netProfit - totalAfterSave;
  const overLimit = totalAfterSave > netProfit;

  const amountOf = (key: string) => parseFloat(amounts[key] || "0") || 0;
  // Amount changed (or a new allocation) → rewrite the allocation.
  const amountChangedKeys = rowKeys.filter((key) => {
    const prev = existingByKey[key];
    return prev ? amountOf(key) !== prev.amount : amountOf(key) > 0;
  });
  // Amount unchanged but date moved → only update the date on the existing rows.
  const dateOnlyKeys = rowKeys.filter((key) => {
    const prev = existingByKey[key];
    return !!prev && prev.amount > 0 && amountOf(key) === prev.amount && (rowDates[key] || today) !== prev.date;
  });
  const changedKeys = [...amountChangedKeys, ...dateOnlyKeys];

  const rowIdsFor = (key: string) => distributions
    .filter((d) => key.startsWith("inv_") ? `inv_${d.investor_id}` === key : !d.investor_id && `sh_${d.shareholder_id}` === key)
    .map((d) => d.id);

  const submit = async () => {
    if (!changedKeys.length) { setErr("No changes to save."); return; }
    if (overLimit) { setErr("Total allocated exceeds the project profit."); return; }
    setSaving(true); setErr("");
    try {
      for (const key of amountChangedKeys) {
        const id = Number(key.split("_")[1]);
        const who = key.startsWith("inv_") ? { investor_id: id } : { shareholder_id: id };
        await profitDistributionsApi.setAllocation(project.id, who, amountOf(key), rowDates[key] || today, notes.trim() || undefined);
      }
      for (const key of dateOnlyKeys) {
        await Promise.all(rowIdsFor(key).map((rowId) => profitDistributionsApi.update(rowId, { distributed_at: rowDates[key] || today })));
      }
      logActivity({ category: "project", action: "update", description: `Profit distribution updated for project "${project.project_name}" — ${changedKeys.length} allocation${changedKeys.length !== 1 ? "s" : ""} changed`, meta: { project_id: project.id } });
      onDone();
      onClose();
    } catch (e: any) {
      setErr(e.message?.includes("does not exist") ? "Run the profit_distributions SQL migration first." : (e.message ?? "Failed to save distribution"));
      onDone();
    } finally { setSaving(false); }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl flex flex-col overflow-hidden max-h-[92vh]">
        <div className="flex items-center justify-between px-6 py-4 border-b flex-shrink-0" style={{ borderColor: "var(--border)" }}>
          <div>
            <h2 className="font-bold text-base" style={{ color: "#1a202c" }}>Distribute Profit — {project.project_name}</h2>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-gray-100"><X size={16} /></button>
        </div>

        <div className="flex-1 overflow-y-auto pb-20 md:pb-0">
          <div className="px-6 pt-4 pb-2 space-y-4">
            {/* Summary boxes */}
            <div className="grid grid-cols-3 gap-2">
              {[
                { label: !project.date_completed ? "ESTIMATED PROFIT" : "TOTAL PROFIT", value: fmtKESFull(Number(project.net_profit)), bg: !project.date_completed ? "linear-gradient(135deg,#fee2e2,#fecaca)" : "linear-gradient(135deg,#dcfce7,#bbf7d0)", color: !project.date_completed ? "#b91c1c" : "#15803d", border: !project.date_completed ? "#fca5a5" : "#86efac" },
                { label: !project.date_completed ? "ESTIMATED DISTRIBUTED" : "DISTRIBUTED", value: fmtKESFull(totalDistributed), bg: "linear-gradient(135deg,#fef9c3,#fde68a)", color: "#92400e", border: "#fbbf24" },
                { label: "REMAINING", value: fmtKES(remaining), bg: remaining < 0 ? "linear-gradient(135deg,#fee2e2,#fecaca)" : "linear-gradient(135deg,#dbeafe,#bfdbfe)", color: remaining < 0 ? "#b91c1c" : "#1d4ed8", border: remaining < 0 ? "#fca5a5" : "#93c5fd" },
              ].map((s: any) => (
                <div key={s.label} className="rounded-xl border px-3 py-2.5 text-center" style={{ background: s.bg, borderColor: s.border }}>
                  <div className="text-[9px] font-bold uppercase tracking-wider mb-0.5" style={{ color: s.color }}>{s.label}</div>
                  <div className="font-bold text-xs" style={{ color: s.color }}>{s.value}</div>
                </div>
              ))}
            </div>

            {/* Set All Dates + Notes */}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-semibold text-gray-600 block mb-1">Set All Dates At Once</label>
                <div className="flex gap-1.5">
                  <input type="date" value={masterDate} onChange={(e) => { setMasterDate(e.target.value); setErr(""); }}
                    className="flex-1 border rounded-xl px-3 py-2 text-sm focus:outline-none"
                    style={{ borderColor: "var(--border)" }} />
                  <button onClick={applyMasterDate}
                    className="px-3 py-2 rounded-xl text-xs font-bold whitespace-nowrap flex-shrink-0"
                    style={{ background: "#eef2ff", color: "#6366f1", border: "1px solid #c7d2fe" }}
                    title="Set this date on every row (saved when you click Save)">
                    Apply All
                  </button>
                </div>
              </div>
              <div>
                <label className="text-xs font-semibold text-gray-600 block mb-1">Notes (optional)</label>
                <input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Any notes…"
                  className="w-full border rounded-xl px-3 py-2 text-sm focus:outline-none"
                  style={{ borderColor: "var(--border)" }} />
              </div>
            </div>

            {/* Section headers */}
            {enrolled.length > 0 && (
              <p className="text-xs font-bold uppercase tracking-wider text-gray-400">Enrolled Shareholders</p>
            )}
          </div>

          {/* Shareholders list */}
          {enrolled.length === 0 ? (
            <div className="px-6 pb-2 text-center">
              <p className="text-sm text-gray-400">No shareholders enrolled.</p>
            </div>
          ) : (
            <div className="px-6 pb-2">
              {enrolled.map((e) => {
                const prevReceived = distributions.filter((d) => d.shareholder_id === e.shareholder_id && !d.investor_id).reduce((s, d) => s + Number(d.amount), 0);
                const key = `sh_${e.shareholder_id}`;
                return (
                  <div key={e.shareholder_id} className="flex items-center gap-2 py-1.5 border-b last:border-b-0" style={{ borderColor: "var(--border)" }}>
                    <div className="flex-1 min-w-0">
                      <p className="font-semibold truncate text-[12px]" style={{ color: "#1a202c" }}><span className="text-[10px] font-bold text-indigo-500 mr-1">#{e.shareholder?.member_number}</span>{e.shareholder?.name}<span className="text-[10px] font-normal text-gray-400">, Current: {fmtKES(prevReceived)}</span></p>
                    </div>
                    <input type="date" value={rowDates[key] ?? today}
                      onChange={(ev) => { setRowDates((prev) => ({ ...prev, [key]: ev.target.value })); setErr(""); }}
                      className="border rounded-lg px-2 py-1 text-[11px] focus:outline-none flex-shrink-0"
                      style={{ borderColor: "var(--border)", color: "#374151", width: 130 }} />
                    <div className="flex items-center border rounded-lg overflow-hidden flex-shrink-0" style={{ borderColor: "var(--border)" }}>
                      <span className="px-2 text-[10px] font-semibold text-gray-400 bg-gray-50 border-r py-1" style={{ borderColor: "var(--border)" }}>KES</span>
                      <input type="number" value={amounts[key] ?? ""} onChange={(ev) => { setAmounts((prev) => ({ ...prev, [key]: ev.target.value })); setErr(""); }}
                        placeholder="0" className="w-24 px-2 py-1 text-xs focus:outline-none text-right" style={{ color: "#1a202c" }} />
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Investors section */}
          {investors.length > 0 && (
            <>
              <div className="px-6 pt-3 pb-1">
                <p className="text-xs font-bold uppercase tracking-wider text-gray-400">External Investors</p>
              </div>
              <div className="px-6 pb-2">
                {investors.map((inv) => {
                  const prevReceived = distributions.filter((d) => d.investor_id === inv.investor_id).reduce((s, d) => s + Number(d.amount), 0);
                  const key = `inv_${inv.investor_id}`;
                  return (
                    <div key={inv.investor_id} className="flex items-center gap-2 py-1.5 border-b last:border-b-0" style={{ borderColor: "var(--border)" }}>
                      <div className="flex-1 min-w-0">
                        <p className="text-xs font-semibold truncate" style={{ color: "#1a202c" }}>
                          <span className="text-[10px] font-bold text-indigo-500 mr-1">#{inv.investor?.member_number}</span>
                          {inv.investor?.name}
                          <span className="text-[10px] font-normal text-amber-500 ml-1">Investor</span>
                          <span className="text-[10px] font-normal text-gray-400">, Current: {fmtKES(prevReceived)}</span>
                        </p>
                      </div>
                      <input type="date" value={rowDates[key] ?? today}
                        onChange={(ev) => { setRowDates((prev) => ({ ...prev, [key]: ev.target.value })); setErr(""); }}
                        className="border rounded-lg px-2 py-1 text-[11px] focus:outline-none flex-shrink-0"
                        style={{ borderColor: "var(--border)", color: "#374151", width: 130 }} />
                      <div className="flex items-center border rounded-lg overflow-hidden flex-shrink-0" style={{ borderColor: "var(--border)" }}>
                        <span className="px-2 text-[10px] font-semibold text-gray-400 bg-gray-50 border-r py-1" style={{ borderColor: "var(--border)" }}>KES</span>
                        <input type="number" value={amounts[key] ?? ""} onChange={(ev) => { setAmounts((prev) => ({ ...prev, [key]: ev.target.value })); setErr(""); }}
                          placeholder="0" className="w-24 px-2 py-1 text-xs focus:outline-none text-right" style={{ color: "#1a202c" }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>

        <div className="px-6 py-4 border-t flex-shrink-0 space-y-2" style={{ borderColor: "var(--border)" }}>
          <div className="flex justify-between items-center px-1">
            <span className="text-xs text-gray-500">Total allocated{changedKeys.length > 0 ? ` · ${changedKeys.length} change${changedKeys.length !== 1 ? "s" : ""}` : ""}</span>
            <span className="text-sm font-bold text-green-600">{fmtKESFull(totalAfterSave)}</span>
          </div>
          {err && <p className="text-xs text-red-500 bg-red-50 rounded-lg px-3 py-2">{err}</p>}
          {overLimit && (
            <p className="text-xs font-semibold text-center px-3 py-2 rounded-lg" style={{ background: "#fef2f2", color: "#dc2626" }}>
              Total allocated ({fmtKESFull(totalAfterSave)}) exceeds project profit ({fmtKESFull(netProfit)}).
            </p>
          )}
          <button onClick={submit} disabled={saving || rowKeys.length === 0 || overLimit || changedKeys.length === 0}
            className="w-full py-3 rounded-xl text-sm font-bold text-white disabled:opacity-50 disabled:cursor-not-allowed"
            style={{ background: "#22c55e" }}>
            {saving ? "Saving…" : totalDistributed > 0 ? "Save Distribution" : "Confirm Distribution"}
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── Delete Confirm Modal ─────────────────────────────────────────────────────

function DeleteConfirmModal({ title, message, onClose, onConfirm }: {
  title: string; message: string;
  onClose: () => void; onConfirm: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);

  const go = async () => {
    setBusy(true);
    try { await onConfirm(); onClose(); }
    catch { /* ignore */ }
    finally { setBusy(false); }
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/50">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm p-6 space-y-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0" style={{ background: "#fef2f2" }}>
            <AlertCircle size={20} color="#ef4444" />
          </div>
          <div>
            <h3 className="font-bold text-sm" style={{ color: "#1a202c" }}>{title}</h3>
            <p className="text-xs text-gray-500 mt-1">{message}</p>
          </div>
        </div>
        <div className="flex gap-3">
          <button onClick={onClose} disabled={busy}
            className="flex-1 py-2.5 rounded-xl text-sm font-semibold border"
            style={{ borderColor: "var(--border)", color: "#64748b" }}>Cancel</button>
          <button onClick={go} disabled={busy}
            className="flex-1 py-2.5 rounded-xl text-sm font-bold text-white disabled:opacity-60"
            style={{ background: "#ef4444" }}>
            {busy ? "Deleting…" : "Delete"}
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── Add Investment Modal ─────────────────────────────────────────────────────

function AddInvestmentModal({
  projectId, onClose, onSaved,
}: { projectId: number; onClose: () => void; onSaved: () => void }) {
  const [investors, setInvestors] = useState<any[]>([]);
  const [search, setSearch] = useState("");
  const [selectedInvestor, setSelectedInvestor] = useState<any | null>(null);
  const [amount, setAmount] = useState("");
  const [notes, setNotes] = useState("");
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => {
    investorsApi.list().then(setInvestors).catch(() => {});
  }, []);

  const filtered = investors.filter((inv) =>
    inv.name.toLowerCase().includes(search.toLowerCase()) ||
    String(inv.member_number).includes(search)
  ).slice(0, 6);

  const handleSave = async () => {
    if (!selectedInvestor) { setErr("Please select an investor."); return; }
    const amt = parseFloat(amount);
    if (!amount || isNaN(amt) || amt <= 0) { setErr("Enter a valid amount."); return; }
    setSaving(true);
    setErr("");
    try {
      await projectInvestmentsApi.create({
        project_id: projectId,
        investor_id: selectedInvestor.id,
        amount: amt,
        notes: notes.trim() || undefined,
        invested_at: date,
      });
      logActivity({ category: "project", action: "create", description: `Investment of KES ${amt.toLocaleString()} by "${selectedInvestor.name}" added to project`, meta: { project_id: projectId, investor_id: selectedInvestor.id, amount: amt } });
      onSaved();
      onClose();
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setSaving(false);
    }
  };

  const fieldCls = "w-full border rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-yellow-200";

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: "rgba(0,0,0,0.45)" }}>
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-5 py-4 border-b" style={{ borderColor: "var(--border)" }}>
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg flex items-center justify-center" style={{ background: "#fefce8" }}>
              <CircleDollarSign size={16} color="#ca8a04" />
            </div>
            <h2 className="font-bold text-base" style={{ color: "#1a202c" }}>Add Investment</h2>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-gray-100"><X size={16} /></button>
        </div>

        <div className="p-5 space-y-4">
          {/* Investor selector */}
          <div>
            <label className="text-xs font-semibold text-gray-500 mb-1 block">Select Investor</label>
            {selectedInvestor ? (
              <div className="flex items-center gap-3 px-3 py-2.5 rounded-xl border-2 cursor-pointer"
                style={{ borderColor: "#ca8a04", background: "#fefce8" }}
                onClick={() => { setSelectedInvestor(null); setSearch(""); }}>
                <div className="w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0 overflow-hidden"
                  style={{ background: selectedInvestor.avatar_color }}>
                  {selectedInvestor.photo_url
                    ? <img src={selectedInvestor.photo_url} alt={selectedInvestor.name} className="w-full h-full object-cover" />
                    : <UserCircle2 size={16} color="rgba(255,255,255,0.9)" strokeWidth={1.5} />}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-semibold" style={{ color: "#1a202c" }}>{selectedInvestor.name}</div>
                  <div className="text-[10px] text-yellow-700">EI#{selectedInvestor.member_number} · Click to change</div>
                </div>
                <CheckCircle2 size={15} color="#ca8a04" />
              </div>
            ) : (
              <div className="space-y-2">
                <div className="relative">
                  <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                  <input
                    className="w-full border rounded-xl pl-8 pr-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-yellow-200"
                    style={{ borderColor: "var(--border)" }}
                    placeholder="Search investors…"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    autoFocus
                  />
                </div>
                {filtered.length > 0 && (
                  <div className="border rounded-xl overflow-hidden" style={{ borderColor: "var(--border)" }}>
                    {filtered.map((inv) => (
                      <button key={inv.id} onClick={() => setSelectedInvestor(inv)}
                        className="w-full flex items-center gap-3 px-3 py-2.5 border-b last:border-0 hover:bg-yellow-50 text-left transition-colors"
                        style={{ borderColor: "var(--border)" }}>
                        <div className="w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0 overflow-hidden"
                          style={{ background: inv.avatar_color }}>
                          {inv.photo_url
                            ? <img src={inv.photo_url} alt={inv.name} className="w-full h-full object-cover" />
                            : <UserCircle2 size={16} color="rgba(255,255,255,0.9)" strokeWidth={1.5} />}
                        </div>
                        <div>
                          <div className="text-sm font-semibold" style={{ color: "#1a202c" }}>{inv.name}</div>
                          <div className="text-[10px] text-gray-400">EI#{inv.member_number}</div>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
                {search && filtered.length === 0 && (
                  <p className="text-xs text-gray-400 text-center py-2">No investors found.</p>
                )}
              </div>
            )}
          </div>

          {/* Amount */}
          <div>
            <label className="text-xs font-semibold text-gray-500 mb-1 block">Amount (KES)</label>
            <div className="relative">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-gray-400">KES</span>
              <input type="number" min="0" className={fieldCls} style={{ borderColor: "var(--border)", paddingLeft: "2.75rem" }}
                placeholder="0" value={amount} onChange={(e) => setAmount(e.target.value)} />
            </div>
          </div>

          {/* Date */}
          <div>
            <label className="text-xs font-semibold text-gray-500 mb-1 block">Investment Date</label>
            <input type="date" className={fieldCls} style={{ borderColor: "var(--border)" }}
              value={date} onChange={(e) => setDate(e.target.value)} />
          </div>

          {/* Notes */}
          <div>
            <label className="text-xs font-semibold text-gray-500 mb-1 block">Notes (optional)</label>
            <textarea rows={2} className={fieldCls} style={{ borderColor: "var(--border)", resize: "none" }}
              placeholder="e.g. Second tranche payment"
              value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>

          {err && (
            <div className="flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold text-red-700 bg-red-50">
              <AlertCircle size={13} /> {err}
            </div>
          )}
        </div>

        <div className="flex gap-2 px-5 pb-5">
          <button onClick={onClose} className="flex-1 py-2.5 rounded-xl border text-sm font-semibold text-gray-500 hover:bg-gray-50"
            style={{ borderColor: "var(--border)" }}>Cancel</button>
          <button onClick={handleSave} disabled={saving}
            className="flex-1 py-2.5 rounded-xl text-sm font-bold text-white disabled:opacity-60 flex items-center justify-center gap-2"
            style={{ background: "#ca8a04" }}>
            {saving ? <><Loader2 size={14} className="animate-spin" /> Saving…</> : "Record Investment"}
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── External Investment Page ─────────────────────────────────────────────────

function ExternalInvestmentPage({
  project, onBack,
}: { project: Project; onBack: () => void }) {
  const [investments, setInvestments] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");
  const [showAdd, setShowAdd] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<number | null>(null);
  const [deleting, setDeleting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setErr("");
    try {
      const data = await projectInvestmentsApi.list(project.id);
      setInvestments(data);
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setLoading(false);
    }
  }, [project.id]);

  useEffect(() => { load(); }, [load]);

  const totalInvested = investments.reduce((s, i) => s + Number(i.amount), 0);

  const handleDelete = async (id: number) => {
    setDeleting(true);
    try {
      await projectInvestmentsApi.remove(id);
      logActivity({ category: "project", action: "delete", description: `Investment #${id} deleted from project "${project.project_name}"`, meta: { investment_id: id, project_id: project.id } });
      setDeleteTarget(null);
      await load();
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="flex flex-col h-full overflow-hidden">
      {/* Breadcrumb header */}
      <div className="flex items-center gap-2 px-4 md:px-5 py-3 border-b bg-white flex-shrink-0" style={{ borderColor: "var(--border)" }}>
        <button onClick={onBack} className="flex items-center gap-1 text-xs font-semibold px-2 py-1.5 rounded-lg hover:bg-gray-100 transition-colors" style={{ color: "#22c55e" }}>
          <ArrowLeft size={13} /> Projects
        </button>
        <span className="text-gray-300 text-xs">›</span>
        <span className="text-xs font-semibold text-gray-500 truncate">{project.project_name}</span>
        <span className="text-gray-300 text-xs">›</span>
        <div className="flex items-center gap-1.5">
          <CircleDollarSign size={14} color="#ca8a04" />
          <span className="text-xs font-bold" style={{ color: "#1a202c" }}>External Investment</span>
        </div>
        <div className="flex-1" />
        <button onClick={() => setShowAdd(true)}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold text-white"
          style={{ background: "#ca8a04" }}>
          <Plus size={13} /> Add Investment
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-4 pb-24 md:pb-4 space-y-4" style={{ background: "var(--background)" }}>
        {/* Summary card */}
        <div className="grid grid-cols-2 gap-3">
          <div className="bg-white rounded-xl border p-4 text-center" style={{ borderColor: "var(--border)" }}>
            <div className="text-xl font-bold" style={{ color: "#ca8a04" }}>{fmtKES(totalInvested)}</div>
            <div className="text-[10px] text-gray-400 mt-0.5 uppercase tracking-wide">Total Invested</div>
          </div>
          <div className="bg-white rounded-xl border p-4 text-center" style={{ borderColor: "var(--border)" }}>
            <div className="text-xl font-bold" style={{ color: "#6366f1" }}>{investments.length}</div>
            <div className="text-[10px] text-gray-400 mt-0.5 uppercase tracking-wide">Records</div>
          </div>
        </div>

        {err && (
          <div className="flex items-center gap-2 px-4 py-3 rounded-xl text-sm font-semibold text-red-700 bg-red-50 border border-red-200">
            <AlertCircle size={14} /> {err}
            <button onClick={load} className="ml-auto underline text-xs">Retry</button>
          </div>
        )}

        {/* Investment list */}
        <div className="bg-white rounded-2xl border overflow-hidden" style={{ borderColor: "var(--border)" }}>
          <div className="px-4 py-3 border-b flex items-center justify-between" style={{ borderColor: "var(--border)", background: "#1e3a5f" }}>
            <span className="text-xs font-bold text-white uppercase tracking-wide">Investments</span>
            <button onClick={load} className="p-1 text-white/60 hover:text-white transition-colors"><RefreshCw size={12} /></button>
          </div>

          {loading ? (
            <div className="flex items-center justify-center gap-2 py-10 text-gray-400 text-sm">
              <Loader2 size={16} className="animate-spin" /> Loading…
            </div>
          ) : investments.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12 text-center px-6">
              <div className="w-12 h-12 rounded-xl flex items-center justify-center mb-3" style={{ background: "#fefce8" }}>
                <CircleDollarSign size={22} color="#ca8a04" />
              </div>
              <p className="text-sm font-semibold text-gray-500">No investments recorded yet</p>
              <p className="text-xs text-gray-400 mt-1">Click "Add Investment" to record the first one.</p>
            </div>
          ) : (
            <div className="divide-y" style={{ borderColor: "var(--border)" }}>
              {investments.map((inv, idx) => (
                <div key={inv.id}
                  className="flex items-center gap-3 px-4 py-3"
                  style={{ background: idx % 2 === 0 ? "#fff" : "#dbeafe22" }}>
                  {/* Investor avatar */}
                  <div className="w-9 h-9 rounded-xl overflow-hidden flex items-center justify-center flex-shrink-0"
                    style={{ background: inv.investor?.avatar_color ?? "#eab308" }}>
                    {inv.investor?.photo_url
                      ? <img src={inv.investor.photo_url} alt={inv.investor.name} className="w-full h-full object-cover" />
                      : <UserCircle2 size={18} color="rgba(255,255,255,0.9)" strokeWidth={1.5} />}
                  </div>
                  {/* Details */}
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-semibold truncate" style={{ color: "#1a202c" }}>
                      <MemberLink type="investor" name={inv.investor?.name}>{inv.investor?.name ?? "Unknown Investor"}</MemberLink>
                    </div>
                    <div className="flex items-center gap-2 mt-0.5">
                      <span className="text-[10px] font-bold" style={{ color: "#ca8a04" }}>EI#{inv.investor?.member_number}</span>
                      <span className="text-[10px] text-gray-400">·</span>
                      <span className="text-[10px] text-gray-400">
                        {new Date(inv.invested_at).toLocaleDateString("en-KE", { day: "2-digit", month: "short", year: "numeric" })}
                      </span>
                      {inv.notes && <><span className="text-[10px] text-gray-400">·</span><span className="text-[10px] text-gray-400 truncate">{inv.notes}</span></>}
                    </div>
                  </div>
                  {/* Amount */}
                  <div className="text-right flex-shrink-0">
                    <div className="text-sm font-bold" style={{ color: "#22c55e" }}>{fmtKES(Number(inv.amount))}</div>
                  </div>
                  {/* Delete */}
                  {deleteTarget === inv.id ? (
                    <div className="flex items-center gap-1 flex-shrink-0">
                      <button onClick={() => handleDelete(inv.id)} disabled={deleting}
                        className="px-2 py-1 rounded-lg text-[10px] font-bold text-white disabled:opacity-50"
                        style={{ background: "#ef4444" }}>
                        {deleting ? "…" : "Yes"}
                      </button>
                      <button onClick={() => setDeleteTarget(null)}
                        className="px-2 py-1 rounded-lg text-[10px] font-bold text-gray-500 hover:bg-gray-100">
                        No
                      </button>
                    </div>
                  ) : (
                    <button onClick={() => setDeleteTarget(inv.id)} className="p-1.5 rounded-lg text-gray-300 hover:text-red-400 hover:bg-red-50 transition-colors flex-shrink-0">
                      <Trash2 size={13} />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {showAdd && (
        <AddInvestmentModal projectId={project.id} onClose={() => setShowAdd(false)} onSaved={load} />
      )}
    </div>
  );
}

// ─── Project Detail View ──────────────────────────────────────────────────────

function ProjectDetailView({
  project: initialProject, onBack, onDeleted,
  shareholders, clients, onUpdated, isAdmin, currentMemberId, currentMemberType, highlightPlotId, openDebtInitially = false,
}: {
  project: Project; onBack: () => void; onDeleted: () => void;
  shareholders: Shareholder[]; clients: Client[];
  onUpdated: (p: Project) => void; isAdmin: boolean;
  currentMemberId?: number; currentMemberType?: string;
  highlightPlotId?: number;
  openDebtInitially?: boolean;
}) {
  const [project, setProject] = useState(initialProject);
  const [plots, setPlots] = useState<Plot[]>([]);
  const [enrolled, setEnrolled] = useState<any[]>([]);
  const [projectInvestorsList, setProjectInvestorsList] = useState<any[]>([]);
  const [distributions, setDistributions] = useState<ProfitDistribution[]>([]);
  const [distReady, setDistReady] = useState(true);
  const [deletingDistId, setDeletingDistId] = useState<number | null>(null);
  const [loadingPlots, setLoadingPlots] = useState(true);
  const [plotSearch, setPlotSearch] = useState("");
  const [flashPlotId, setFlashPlotId] = useState<number | undefined>(highlightPlotId);
  const plotCardRefs = useRef<Record<number, HTMLDivElement | null>>({});
  const [loadErr, setLoadErr] = useState("");
  const [enrollErr, setEnrollErr] = useState("");
  const [generatingPlots, setGeneratingPlots] = useState(false);
  const [assignTarget, setAssignTarget] = useState<Plot | null>(null);
  const [addCoOwnerTarget, setAddCoOwnerTarget] = useState<Plot | null>(null);
  const [coOwnersMap, setCoOwnersMap] = useState<Record<number, PlotCoOwner[]>>({});
  const [coOwnersOpen, setCoOwnersOpen] = useState<Record<number, boolean>>({});
  const [viewPaymentsOpen, setViewPaymentsOpen] = useState<Record<number, boolean>>({});
  const [plotPaymentsMap, setPlotPaymentsMap] = useState<Record<number, PlotPayment[]>>({});
  const [loadingPlotPayments, setLoadingPlotPayments] = useState<Record<number, boolean>>({});
  const [deletingPlotPaymentId, setDeletingPlotPaymentId] = useState<number | null>(null);
  const [confirmDeletePlotPaymentId, setConfirmDeletePlotPaymentId] = useState<number | null>(null);
  const [payTarget, setPayTarget] = useState<Plot | null>(null);
  const [editPlotTarget, setEditPlotTarget] = useState<Plot | null>(null);
  const [deletePlotTarget, setDeletePlotTarget] = useState<Plot | null>(null);
  const [open, setOpen] = useState<Record<string, boolean>>({ plots: false, shareholders: false, allocation: false, debt: openDebtInitially, distributions: false, documents: false });
  const [showEditProject, setShowEditProject] = useState(false);
  const [showDeleteProject, setShowDeleteProject] = useState(false);
  const [showEnroll, setShowEnroll] = useState(false);
  const [showDistribute, setShowDistribute] = useState(false);
  const [distributeForMember, setDistributeForMember] = useState<any | null>(null);
  const [showInvestments, setShowInvestments] = useState(false);
  const [confirmUnenroll, setConfirmUnenroll] = useState<any | null>(null);
  const [unenrolling, setUnenrolling] = useState(false);
  const [confirmDeleteDist, setConfirmDeleteDist] = useState<any | null>(null);
  const [editDist, setEditDist] = useState<ProfitDistribution | null>(null);

  const load = useCallback(async () => {
    setLoadingPlots(true);
    setLoadErr("");
    setEnrollErr("");

    // Load plots
    try {
      // Use the same stored-total and payment-history reconciliation as My Plots.
      const p = await plotsApi.listByProject(project.id);
      setPlots(p);

      // Load co-owners for all plots
      const coMap: Record<number, PlotCoOwner[]> = {};
      await Promise.all(p.map(async (plot) => {
        try {
          const co = await plotCoOwnersApi.listByPlot(plot.id);
          if (co.length > 0) coMap[plot.id] = co;
        } catch { /* table may not exist yet */ }
      }));
      setCoOwnersMap(coMap);
    } catch (e: any) {
      setLoadErr(e?.message ?? "Failed to load plots");
    }

    // Load enrolled shareholders
    try {
      const e = await projectsApi.getEnrolled(project.id);
      setEnrolled(e);
    } catch (e: any) {
      setEnrollErr(e?.message ?? "Failed to load enrolled members");
    }

    setLoadingPlots(false);

    // Distributions (table may not exist yet — silent fallback is OK)
    try {
      const d = await profitDistributionsApi.listByProject(project.id);
      setDistributions(d);
      setDistReady(true);
    } catch {
      setDistributions([]);
      setDistReady(false);
    }

    // Project investors (for profit distribution)
    try {
      const inv = await projectInvestmentsApi.list(project.id);
      setProjectInvestorsList(inv);
    } catch {
      setProjectInvestorsList([]);
    }
  }, [project.id]);

  // Regenerate plots for projects created before the plots table existed
  const handleGeneratePlots = async () => {
    setGeneratingPlots(true);
    setLoadErr("");
    try {
      await projectsApi.generatePlots(project);
      await load();
    } catch (e: any) {
      setLoadErr(e?.message ?? "Failed to generate plots");
    } finally {
      setGeneratingPlots(false);
    }
  };

  useEffect(() => { load(); }, [load]);

  // Scroll to and flash-highlight the deep-linked plot once plots load
  useEffect(() => {
    if (!flashPlotId || loadingPlots) return;
    const el = plotCardRefs.current[flashPlotId];
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      const t = setTimeout(() => setFlashPlotId(undefined), 2000);
      return () => clearTimeout(t);
    }
  }, [flashPlotId, loadingPlots]);

  const toggleViewPayments = async (plotId: number) => {
    const nowOpen = !viewPaymentsOpen[plotId];
    setViewPaymentsOpen((o) => ({ ...o, [plotId]: nowOpen }));
    if (nowOpen && !plotPaymentsMap[plotId]) {
      setLoadingPlotPayments((l) => ({ ...l, [plotId]: true }));
      try {
        const data = await plotPaymentsApi.listByPlot(plotId);
        setPlotPaymentsMap((m) => ({ ...m, [plotId]: data }));
      } finally {
        setLoadingPlotPayments((l) => ({ ...l, [plotId]: false }));
      }
    }
  };

  const handleDeletePlotPayment = async (paymentId: number, plotId: number) => {
    setDeletingPlotPaymentId(paymentId);
    try {
      await plotPaymentsApi.remove(paymentId);
      setPlotPaymentsMap((m) => ({ ...m, [plotId]: (m[plotId] ?? []).filter((p) => p.id !== paymentId) }));
      await load();
    } finally {
      setDeletingPlotPaymentId(null);
      setConfirmDeletePlotPaymentId(null);
    }
  };

  const allocated = plots.filter((p) => p.status === "assigned");
  const available = plots.filter((p) => p.status === "available");
  const allocPct = plots.length > 0 ? Math.round((allocated.length / plots.length) * 100) : 0;

  const totalDistributed = distributions.reduce((s, d) => s + Number(d.amount), 0);
  const remaining = Math.max(0, Number(project.net_profit) - totalDistributed);

  const handleAssign = async (plotId: number, payload: PlotAssignPayload) => {
    await plotsApi.assign(plotId, payload);
    const assignedPlot = plots.find((p) => p.id === plotId);
    logActivity({ category: "plot", action: "update", description: `Plot ${assignedPlot?.plot_number ?? plotId} assigned in project "${project.project_name}"`, meta: { plot_id: plotId, project_id: project.id } });
    await load();
    // Fire plot-assigned SMS (non-blocking)
    const member = payload.assigned_to_type === "shareholder"
      ? shareholders.find((s) => s.id === payload.assigned_to_id)
      : clients.find((c) => c.id === payload.assigned_to_id);
    if (member?.phone) {
      const plot = plots.find((p) => p.id === plotId);
      sendSms(
        member.phone,
        smsTemplates.plotAssigned(
          member.name.split(" ")[0],
          plot?.plot_number ?? String(plotId),
          project.project_name,
          plot?.price ? `KES ${Number(plot.price).toLocaleString()}` : "",
        ),
        SMS_TRIGGERS.plotAssigned,
      ).catch(() => {});
    }
  };

  const handleUnassign = async (plotId: number) => {
    const unassignedPlot = plots.find((p) => p.id === plotId);
    await plotsApi.unassign(plotId);
    await plotCoOwnersApi.removeAllForPlot(plotId).catch(() => {});
    logActivity({ category: "plot", action: "update", description: `Plot ${unassignedPlot?.plot_number ?? plotId} unassigned in project "${project.project_name}"`, meta: { plot_id: plotId, project_id: project.id } });
    await load();
  };

  const handlePayment = async (plotId: number, amount: number, method: PayMethod = "cash", ref?: string, _viaStk?: boolean, phone?: string, extras?: { paidBy?: string; comment?: string; paymentDate?: string }) => {
    const plot = plots.find((p) => p.id === plotId);
    const today = extras?.paymentDate || new Date().toISOString().slice(0, 10);

    // For STK: try resolving payer name/phone from Safaricom callback
    let payerName = extras?.paidBy || (plot ? assignedName(plot) : "");
    let payerPhone = phone ?? "";
    if (method === "mpesa" && ref && !extras?.paidBy) {
      try {
        const { data: cbRow } = await supabase.from("app_settings").select("value").eq("key", "mpesa_callback_last").maybeSingle();
        if (cbRow?.value) {
          const stkCb = (cbRow.value as any)?.Body?.stkCallback ?? cbRow.value;
          const cbItems: { Name: string; Value?: string | number }[] = stkCb?.CallbackMetadata?.Item ?? [];
          const cbPhone = String(cbItems.find((i) => i.Name === "PhoneNumber")?.Value ?? "");
          if (cbPhone) {
            payerPhone = cbPhone;
            const norm = cbPhone.replace(/^254/, "0");
            const [shRows, clRows] = await Promise.all([
              supabase.from("shareholders").select("name").or(`phone.eq.${cbPhone},phone.eq.${norm}`).limit(1),
              supabase.from("clients").select("name").or(`phone.eq.${cbPhone},phone.eq.${norm}`).limit(1),
            ]);
            const found = shRows.data?.[0]?.name ?? clRows.data?.[0]?.name;
            if (found) payerName = found;
          }
        }
      } catch { /* best-effort */ }
    }

    const structuredNotes = JSON.stringify({
      method: method === "mpesa" ? "Mpesa" : method === "bank" ? "Bank Transfer" : method === "cheque" ? "Cheque" : method === "commission" ? "Commission" : "Cash",
      ref: ref ?? "",
      paidBy: payerName,
      phone: payerPhone,
      fine: "",
      status: "",
      note: extras?.comment ?? "",
    });
    await plotsApi.recordPayment(plotId, amount, structuredNotes, today);
    logActivity({ category: "plot", action: "payment", description: `Plot ${plot?.plot_number ?? plotId} payment of KES ${amount.toLocaleString()} via ${method} by ${payerName} in project "${project.project_name}"`, meta: { plot_id: plotId, amount, method } });
    if (method === "mpesa" && plot) {
      const { paymentsApi } = await import("@/lib/api");
      const baseComment = `PHONE:${payerPhone}|ACCOUNT:${plot.plot_number}`;
      await paymentsApi.create({
        payment_id: ref ?? undefined,
        date_paid: today,
        amount,
        paid_by: payerName,
        purpose: "Plot Payment",
        mode: "Mpesa",
        comment: extras?.comment ? `${baseComment} · ${extras.comment}` : baseComment,
      });
    }
    await load();
  };

  const handleEditProject = async (data: Partial<Omit<Project, "id" | "created_at">>) => {
    const updated = await projectsApi.update(project.id, data);
    setProject(updated);
    onUpdated(updated);
    logActivity({ category: "project", action: "update", description: `Project "${updated.project_name}" updated`, meta: { id: updated.id } });
  };

  const handleDeleteProject = async () => {
    logActivity({ category: "project", action: "delete", description: `Project "${project.project_name}" deleted`, meta: { id: project.id } });
    await projectsApi.remove(project.id);
    onDeleted();
  };

  const handleEditPlot = async (data: { plot_number: string; price: number; size: number }) => {
    await plotsApi.update(editPlotTarget!.id, data);
    logActivity({ category: "plot", action: "update", description: `Plot ${data.plot_number} updated in project "${project.project_name}"`, meta: { plot_id: editPlotTarget!.id } });
    await load();
  };

  const handleDeletePlot = async () => {
    logActivity({ category: "plot", action: "delete", description: `Plot ${deletePlotTarget!.plot_number} deleted from project "${project.project_name}"`, meta: { plot_id: deletePlotTarget!.id } });
    await plotsApi.remove(deletePlotTarget!.id);
    setDeletePlotTarget(null);
    await load();
  };

  const handleUnenroll = async (enrollRow: any) => {
    setUnenrolling(true);
    try {
      await profitDistributionsApi.removeByShareholderAndProject(project.id, enrollRow.shareholder_id).catch(() => {});
      await projectsApi.unenrollShareholder(project.id, enrollRow.shareholder_id);
      logActivity({ category: "project", action: "update", description: `Shareholder unenrolled from project "${project.project_name}"`, meta: { project_id: project.id, shareholder_id: enrollRow.shareholder_id } });
      await load();
    } finally {
      setUnenrolling(false);
      setConfirmUnenroll(null);
    }
  };

  const handleDistributeToOne = async (enrollRow: any) => {
    const perMember = enrolled.length > 0 ? Math.floor(remaining / enrolled.length) : 0;
    if (perMember <= 0) return;
    await profitDistributionsApi.create([{ project_id: project.id, shareholder_id: enrollRow.shareholder_id, amount: perMember }]);
    await load();
    setDistributeForMember(null);
  };

  const toggle = (k: string) => setOpen((o) => {
    const isOpen = o[k];
    const allClosed = Object.fromEntries(Object.keys(o).map((key) => [key, false]));
    return { ...allClosed, [k]: !isOpen };
  });

  const assignedName = (p: Plot) => {
    if (p.assigned_to_type === "shareholder") {
      const s = shareholders.find((x) => x.id === p.assigned_to_id);
      return s ? `${s.name} (EW#${s.member_number})` : `Member #${p.assigned_to_id}`;
    }
    if (p.assigned_to_type === "client") {
      const c = clients.find((x) => x.id === p.assigned_to_id);
      return c ? c.name : `Client #${p.assigned_to_id}`;
    }
    return "—";
  };

  const debtRows = allocated.map((plot) => {
    const sold = Number(plot.price) || 0;
    const paid = Math.min(Number(plot.paid_amount) || 0, sold);
    return {
      plot,
      owner: assignedName(plot),
      sold,
      paid,
      balance: Math.max(0, sold - paid),
      paidPct: sold > 0 ? Math.min(100, Math.round((paid / sold) * 100)) : 0,
    };
  });
  const debtSold = debtRows.reduce((sum, row) => sum + row.sold, 0);
  const debtPaid = debtRows.reduce((sum, row) => sum + row.paid, 0);
  const debtBalance = debtRows.reduce((sum, row) => sum + row.balance, 0);
  const projectPaidPct = debtSold > 0 ? Math.min(100, Math.round((debtPaid / debtSold) * 100)) : 0;

  // Per-shareholder distributed amount map
  const distByMember: Record<number, number> = {};
  for (const d of distributions) {
    distByMember[d.shareholder_id] = (distByMember[d.shareholder_id] || 0) + Number(d.amount);
  }

  if (showInvestments) {
    return <ExternalInvestmentPage project={project} onBack={() => setShowInvestments(false)} />;
  }

  return (
    <div className="flex flex-col h-full overflow-hidden">
      {/* Header */}
      <div className="px-4 py-3 border-b flex-shrink-0 bg-white" style={{ borderColor: "var(--border)" }}>
        <div className="flex items-center gap-2 flex-wrap">
          <button onClick={onBack} className="flex items-center gap-1 text-xs font-semibold px-2 py-1.5 rounded-lg hover:bg-gray-100 flex-shrink-0" style={{ color: "#64748b" }}>
            <ArrowLeft size={13} /> Projects
          </button>
          <span className="text-gray-300 flex-shrink-0">›</span>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="font-bold text-sm truncate" style={{ color: "#1a202c" }}>{project.project_name}</h1>
              <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-full flex-shrink-0"
                style={project.date_completed
                  ? { background: "#f0fdf4", color: "#16a34a" }
                  : { background: "#eff6ff", color: "#2563eb" }}>
                {project.date_completed ? "✓ Completed" : "● Active"}
              </span>
            </div>
            <p className="text-[10px] text-gray-400 flex items-center gap-1 mt-0.5">
              <MapPin size={9} />{project.location || "No location"}
              {project.date_started && (
                <span className="ml-1">
                  · Started {new Date(project.date_started).toLocaleDateString("en-KE", { day: "2-digit", month: "short", year: "numeric" })}
                </span>
              )}
              {project.date_completed && (
                <span>· Completed {new Date(project.date_completed).toLocaleDateString("en-KE", { day: "2-digit", month: "short", year: "numeric" })}</span>
              )}
            </p>
          </div>
          {isAdmin && (
            <div className="flex items-center gap-1.5 flex-shrink-0 flex-wrap">
              <button onClick={() => setShowDistribute(true)}
                disabled={remaining <= 0}
                title={remaining <= 0 ? "No remaining profit to distribute" : undefined}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold text-white disabled:opacity-40 disabled:cursor-not-allowed"
                style={{ background: "#22c55e" }}>
                <TrendingUp size={12} /> Distribute Profit
              </button>
              <button onClick={() => setShowInvestments(true)}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold"
                style={{ background: "#fefce8", color: "#ca8a04" }}>
                <CircleDollarSign size={12} /> External Investment
              </button>
              <button onClick={() => setShowEnroll(true)}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold"
                style={{ background: "#eef2ff", color: "#4f46e5" }}>
                <UserPlus size={12} /> Enroll Members
              </button>
              <button onClick={() => setShowEditProject(true)}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold"
                style={{ background: "#f1f5f9", color: "#475569" }}>
                <Edit2 size={12} /> Edit
              </button>
              <button onClick={() => setShowDeleteProject(true)}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold"
                style={{ background: "#fef2f2", color: "#ef4444" }}>
                <Trash2 size={12} /> Delete
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-4 pb-24 md:pb-4 space-y-3" style={{ background: "var(--background)" }}>
        {/* Stats row */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
          {[
            { label: "Total Plots",   value: plots.length || project.number_of_plots,   color: "#6366f1", bg: "#eef2ff" },
            { label: "Project Cost",  value: fmtKESFull(Number(project.project_cost)),   color: "#1e2d4a", bg: "#f8fafc" },
            { label: "Total Size",    value: `${project.size_acres} ac`,                 color: "#14b8a6", bg: "#f0fdfa" },
            { label: "Members",       value: enrolled.length,                            color: "#22c55e", bg: "#f0fdf4" },
          ].map((s) => (
            <div key={s.label} className="rounded-xl border p-3 text-center" style={{ borderColor: "var(--border)", background: s.bg }}>
              <div className="font-bold text-lg" style={{ color: s.color }}>{s.value}</div>
              <div className="text-[10px] text-gray-400 mt-0.5 uppercase tracking-wide">{s.label}</div>
            </div>
          ))}
        </div>

        {/* Error banners */}
        {loadErr && (
          <div className="flex items-start gap-2 bg-red-50 border border-red-200 rounded-xl px-4 py-3">
            <AlertCircle size={15} className="text-red-500 flex-shrink-0 mt-0.5" />
            <div className="flex-1">
              <p className="text-xs text-red-700 font-semibold">Failed to load data</p>
              <p className="text-xs text-red-600 mt-0.5">{loadErr}</p>
            </div>
            <button onClick={load} className="text-xs font-bold text-red-600 hover:text-red-800 flex-shrink-0">Retry</button>
          </div>
        )}
        {enrollErr && (
          <div className="flex items-start gap-2 bg-amber-50 border border-amber-200 rounded-xl px-4 py-3">
            <AlertCircle size={15} className="text-amber-500 flex-shrink-0 mt-0.5" />
            <div className="flex-1">
              <p className="text-xs text-amber-700 font-semibold">Could not load enrolled members</p>
              <p className="text-xs text-amber-600 mt-0.5">{enrollErr}</p>
            </div>
          </div>
        )}

        {/* Generate plots prompt — admin only */}
        {isAdmin && !loadingPlots && !loadErr && plots.length === 0 && project.number_of_plots > 0 && (
          <div className="flex items-center gap-3 bg-indigo-50 border border-indigo-200 rounded-xl px-4 py-3">
            <AlertCircle size={15} className="text-indigo-500 flex-shrink-0" />
            <p className="text-xs text-indigo-700 flex-1">
              This project has <strong>{project.number_of_plots} plots</strong> defined but none exist in the database yet.
            </p>
            <button onClick={handleGeneratePlots} disabled={generatingPlots}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold text-white disabled:opacity-60"
              style={{ background: "#4f46e5" }}>
              {generatingPlots ? <Loader2 size={11} className="animate-spin" /> : <Plus size={11} />}
              {generatingPlots ? "Generating…" : "Generate Plots"}
            </button>
          </div>
        )}
        {isAdmin && !loadingPlots && !loadErr && plots.length > 0 && project.number_of_plots > plots.length && (
          <div className="flex items-center gap-3 bg-amber-50 border border-amber-200 rounded-xl px-4 py-3">
            <AlertCircle size={15} className="text-amber-500 flex-shrink-0" />
            <p className="text-xs text-amber-700 flex-1">
              Project is set to <strong>{project.number_of_plots} plots</strong> but only <strong>{plots.length}</strong> exist.{" "}
              {project.number_of_plots - plots.length} plot(s) missing.
            </p>
            <button onClick={handleGeneratePlots} disabled={generatingPlots}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold text-white disabled:opacity-60"
              style={{ background: "#d97706" }}>
              {generatingPlots ? <Loader2 size={11} className="animate-spin" /> : <Plus size={11} />}
              {generatingPlots ? "Adding…" : `Add ${project.number_of_plots - plots.length} Plot(s)`}
            </button>
          </div>
        )}

        {/* Profit boxes */}
        {(
          <div className="grid grid-cols-3 gap-2">
            {[
              {
                label: !project.date_completed ? "ESTIMATED PROFIT" : "TOTAL PROFIT",
                value: fmtKESFull(Number(project.net_profit)),
                bg: !project.date_completed ? "linear-gradient(135deg,#fee2e2,#fecaca)" : "linear-gradient(135deg,#dcfce7,#bbf7d0)",
                color: !project.date_completed ? "#b91c1c" : "#15803d",
                border: !project.date_completed ? "#fca5a5" : "#86efac",
              },
              {
                label: !project.date_completed ? "ESTIMATED DISTRIBUTED" : "DISTRIBUTED",
                value: fmtKESFull(totalDistributed),
                bg: "linear-gradient(135deg,#fef9c3,#fde68a)",
                color: "#92400e",
                border: "#fbbf24",
              },
              {
                label: "REMAINING",
                value: fmtKESFull(remaining),
                bg: "linear-gradient(135deg,#dbeafe,#bfdbfe)",
                color: "#1d4ed8",
                border: "#93c5fd",
              },
            ].map((s) => (
              <div key={s.label} className="rounded-xl border px-3 py-3 text-center" style={{ background: s.bg, borderColor: s.border }}>
                <div className="text-[9px] font-bold uppercase tracking-wider mb-1" style={{ color: s.color }}>{s.label}</div>
                <div className="font-bold text-sm" style={{ color: s.color }}>{s.value}</div>
              </div>
            ))}
          </div>
        )}

        {isAdmin && !distReady && (
          <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 text-xs text-amber-700">
            <strong>profit_distributions</strong> table not found. Run the SQL migration to enable profit tracking.
          </div>
        )}

        {/* Plots accordion (includes plot allocation progress) */}
        {(() => {
          const visiblePlots = isAdmin ? plots : plots.filter((p) => p.status !== "assigned");
          const searchTerm = plotSearch.trim().toLowerCase();
          const filteredPlots = searchTerm ? visiblePlots.filter((plot) => {
            const assignedName = plot.assigned_to_type === "client"
              ? clients.find((member) => member.id === plot.assigned_to_id)?.name ?? plot.client?.name
              : shareholders.find((member) => member.id === plot.assigned_to_id)?.name ?? plot.shareholder?.name;
            return [plot.plot_number, assignedName, plot.assigned_to_type]
              .some((value) => String(value ?? "").toLowerCase().includes(searchTerm));
          }) : visiblePlots;
          return (
        <div className="bg-white rounded-xl border overflow-hidden" style={{ borderColor: "var(--border)" }}>
          <button onClick={() => toggle("plots")} className="w-full flex items-center gap-3 px-4 py-3 hover:bg-gray-50">
            <div className="w-7 h-7 rounded-lg flex items-center justify-center flex-shrink-0" style={{ background: "#eef2ff" }}>
              <MapPin size={14} color="#6366f1" />
            </div>
            <span className="font-bold text-sm flex-1 text-left" style={{ color: "#1a202c" }}>
              {isAdmin ? `Plots (${plots.length})` : `Available Plots (${visiblePlots.length})`}
            </span>
            {isAdmin && <span className="text-xs mr-1">
              <span className="text-gray-400">{available.length} available</span>
              <span className="mx-1 text-gray-200">·</span>
              <span className="text-indigo-500">{allocated.length} allocated</span>
              <span className="mx-1 text-gray-200">·</span>
              <span className="font-semibold text-indigo-600">{allocPct}%</span>
            </span>}
            <ChevronDown size={15} className={`text-gray-400 transition-transform flex-shrink-0 ${open.plots ? "rotate-180" : ""}`} />
          </button>
          {open.plots && (
            <div className="border-t p-4" style={{ borderColor: "var(--border)" }}>
              {/* Allocation progress (formerly the Plot Allocation card) */}
              <div className="mb-4">
                <div className="h-2.5 rounded-full overflow-hidden mb-1" style={{ background: "#e2e8f0" }}>
                  <div className="h-full rounded-full transition-all" style={{ width: `${allocPct}%`, background: "#6366f1" }} />
                </div>
                <p className="text-xs text-gray-500">{allocPct}% of plots allocated ({allocated.length}/{plots.length})</p>
              </div>
              <div className="relative mb-4">
                <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                <input
                  type="search"
                  value={plotSearch}
                  onChange={(event) => setPlotSearch(event.target.value)}
                  placeholder="Search plot number, assigned name, or type (client/shareholder)"
                  aria-label="Search plots by plot number, assigned name, or owner type"
                  className="w-full rounded-lg border py-2 pl-9 pr-9 text-sm outline-none focus:ring-2 focus:ring-indigo-100"
                  style={{ borderColor: "var(--border)" }}
                />
                {plotSearch && (
                  <button type="button" onClick={() => setPlotSearch("")} aria-label="Clear plot search"
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600">
                    <X size={14} />
                  </button>
                )}
              </div>
              {loadingPlots ? (
                <div className="flex justify-center py-6"><Loader2 size={20} className="animate-spin text-gray-300" /></div>
              ) : filteredPlots.length === 0 ? (
                <p className="text-xs text-gray-400">{searchTerm ? `No plots match "${plotSearch.trim()}".` : isAdmin ? "No plots found." : "No available plots at this time."}</p>
              ) : (
                <div className="grid max-w-6xl gap-3" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 360px), 1fr))" }}>
                  {filteredPlots.map((p) => (
                    <PlotCard
                      key={p.id}
                      plot={p}
                      projectName={project.project_name}
                      isAdmin={isAdmin}
                      canViewDocs={p.assigned_to_id === currentMemberId && p.assigned_to_type === currentMemberType}
                      shareholders={shareholders as any}
                      clients={clients as any}
                      coOwners={coOwnersMap[p.id] ?? []}
                      highlight={flashPlotId === p.id}
                      cardRef={(el) => { plotCardRefs.current[p.id] = el; }}
                      onChanged={load}
                      onDelete={async () => {
                        logActivity({ category: "plot", action: "delete", description: `Plot ${p.plot_number} deleted from project "${project.project_name}"`, meta: { plot_id: p.id } });
                        await plotsApi.remove(p.id);
                        await load();
                      }}
                    />
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
          );
        })()}

        {/* Debt Management accordion — admin only */}
        {isAdmin && (
          <div className="bg-white rounded-xl border overflow-hidden" style={{ borderColor: open.debt ? "#fecaca" : "var(--border)" }}>
            <button onClick={() => toggle("debt")} className="w-full flex items-center gap-3 px-4 py-3 hover:bg-red-50/50">
              <div className="w-7 h-7 rounded-lg flex items-center justify-center flex-shrink-0" style={{ background: "#fef2f2" }}>
                <CircleDollarSign size={14} color="#dc2626" />
              </div>
              <span className="font-bold text-sm flex-1 text-left" style={{ color: "#991b1b" }}>Debt Management</span>
              <span className="text-xs font-bold text-red-600">{fmtKESFull(debtBalance)}</span>
              <ChevronDown size={15} className={`text-red-400 transition-transform flex-shrink-0 ${open.debt ? "rotate-180" : ""}`} />
            </button>
            {open.debt && (
              <div className="border-t" style={{ borderColor: "#fecaca" }}>
                <div className="p-4" style={{ background: "#fffafa" }}>
                  <div className="grid grid-cols-3 gap-2 mb-3">
                    {[
                      { label: "Sold", value: debtSold, color: "#1e2d4a" },
                      { label: "Paid", value: debtPaid, color: "#16a34a" },
                      { label: "Balance", value: debtBalance, color: "#dc2626" },
                    ].map((item) => (
                      <div key={item.label} className="rounded-lg border bg-white px-3 py-2" style={{ borderColor: "#fee2e2" }}>
                        <p className="text-[9px] font-bold uppercase tracking-wider text-gray-400">{item.label}</p>
                        <p className="text-xs font-extrabold mt-0.5" style={{ color: item.color }}>{fmtKESFull(item.value)}</p>
                      </div>
                    ))}
                  </div>
                  <div className="h-2.5 rounded-full overflow-hidden bg-red-100">
                    <div className="h-full rounded-full bg-red-600 transition-all" style={{ width: `${projectPaidPct}%` }} />
                  </div>
                  <div className="flex justify-between mt-1 text-[10px]">
                    <span className="font-semibold text-red-700">Sold vs Paid vs Balance</span>
                    <span className="font-bold text-red-700">{projectPaidPct}% paid</span>
                  </div>
                </div>

                {debtRows.length === 0 ? (
                  <p className="px-4 py-4 text-xs text-gray-400">No allocated plots in this project.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead>
                        <tr style={{ background: "#7f1d1d" }}>
                          {["Client / Shareholder", "Plot No.", "Amount Paid", "Amount Due", "Progress"].map((heading) => (
                            <th key={heading} className="px-3 py-2 text-left font-semibold text-white whitespace-nowrap">{heading}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {debtRows.map((row, index) => (
                          <tr key={row.plot.id} className="border-t" style={{ borderColor: "#fee2e2", background: index % 2 === 0 ? "#fff" : "#fff7f7" }}>
                            <td className="px-3 py-2 font-semibold whitespace-nowrap" style={{ color: "#1a202c" }}>{row.owner}</td>
                            <td className="px-3 py-2 text-gray-600 whitespace-nowrap">{row.plot.plot_number}</td>
                            <td className="px-3 py-2 font-bold text-green-600 whitespace-nowrap">{fmtKESFull(row.paid)}</td>
                            <td className="px-3 py-2 font-bold text-red-600 whitespace-nowrap">{fmtKESFull(row.balance)}</td>
                            <td className="px-3 py-2 min-w-32">
                              <div className="h-1.5 rounded-full overflow-hidden bg-red-100">
                                <div className="h-full rounded-full bg-red-600" style={{ width: `${row.paidPct}%` }} />
                              </div>
                              <span className="text-[9px] font-bold text-red-600">{row.paidPct}%</span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot>
                        <tr style={{ background: "#450a0a" }}>
                          <td colSpan={2} className="px-3 py-2 font-bold text-white">Project Total</td>
                          <td className="px-3 py-2 font-bold text-white whitespace-nowrap">{fmtKESFull(debtPaid)}</td>
                          <td className="px-3 py-2 font-bold text-white whitespace-nowrap">{fmtKESFull(debtBalance)}</td>
                          <td />
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Profit Distributions accordion — admin only */}
        {isAdmin && <div className="bg-white rounded-xl border overflow-hidden" style={{ borderColor: "var(--border)" }}>
          <button onClick={() => toggle("distributions")} className="w-full flex items-center gap-3 px-4 py-3 hover:bg-gray-50">
            <div className="w-7 h-7 rounded-lg flex items-center justify-center flex-shrink-0" style={{ background: "#f0fdf4" }}>
              <TrendingUp size={14} color="#22c55e" />
            </div>
            <span className="font-bold text-sm flex-1 text-left" style={{ color: "#1a202c" }}>Profit Distributions ({distributions.length})</span>
            <ChevronDown size={15} className={`text-gray-400 transition-transform flex-shrink-0 ${open.distributions ? "rotate-180" : ""}`} />
          </button>
          {open.distributions && (
            <div className="border-t" style={{ borderColor: "var(--border)" }}>
              {distributions.length === 0 ? (
                <p className="px-4 py-3 text-xs text-gray-400">No distributions recorded yet.</p>
              ) : (
                <div className="divide-y" style={{ borderColor: "var(--border)" }}>
                  {distributions.map((d) => {
                    const isInvestor = !!d.investor_id;
                    const name = isInvestor ? d.investor?.name : d.shareholder?.name;
                    const memberNum = isInvestor ? d.investor?.member_number : d.shareholder?.member_number;
                    const isDeleting = deletingDistId === d.id;
                    return (
                      <div key={d.id} className="px-4 py-2.5 flex items-center justify-between gap-2">
                        <div className="flex-1 min-w-0">
                          <p className="text-xs font-semibold flex items-center gap-1.5" style={{ color: "#1a202c" }}>
                            {name}
                            {isInvestor && <span className="text-[9px] font-bold px-1 py-0.5 rounded" style={{ background: "#fffbeb", color: "#d97706" }}>Investor</span>}
                          </p>
                          <p className="text-[10px] text-gray-400">#{memberNum} · {new Date(d.distributed_at).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}</p>
                          {d.notes && <p className="text-[10px] text-gray-400 truncate mt-0.5 italic" title={d.notes}>{d.notes}</p>}
                        </div>
                        <div className="flex flex-col items-end shrink-0 gap-0.5">
                          <span className="text-xs font-bold text-green-600">{fmtKESFull(Number(d.amount))}</span>
                          {!project.date_completed && (
                            <span className="text-[9px] font-bold px-1.5 py-0.5 rounded" style={{ background: "#fef2f2", color: "#dc2626" }}>Estimated</span>
                          )}
                        </div>
                        {isAdmin && (
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              onClick={() => setEditDist(d)}
                              className="px-2 py-1 rounded-lg text-[10px] font-bold hover:opacity-80"
                              style={{ background: "#eef2ff", color: "#6366f1" }}
                              title="Edit distribution"
                            >
                              EDIT
                            </button>
                            <button
                              disabled={isDeleting}
                              onClick={() => setConfirmDeleteDist(d)}
                              className="w-6 h-6 flex items-center justify-center rounded hover:bg-red-50 text-gray-300 hover:text-red-500 transition-colors disabled:opacity-40"
                              title="Delete distribution"
                            >
                              {isDeleting ? (
                                <svg className="animate-spin w-3.5 h-3.5" viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="3" strokeDasharray="32" strokeDashoffset="10" /></svg>
                              ) : (
                                <svg viewBox="0 0 24 24" className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4h6v2"/></svg>
                              )}
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>}

        {/* Enrolled Shareholders accordion — admin only */}
        {isAdmin && <div className="bg-white rounded-xl border overflow-hidden" style={{ borderColor: "var(--border)" }}>
          <button onClick={() => toggle("shareholders")} className="w-full flex items-center gap-3 px-4 py-3 hover:bg-gray-50">
            <div className="w-7 h-7 rounded-lg flex items-center justify-center flex-shrink-0" style={{ background: "#f0fdf4" }}>
              <Users size={14} color="#22c55e" />
            </div>
            <span className="font-bold text-sm flex-1 text-left" style={{ color: "#1a202c" }}>Enrolled Shareholders ({enrolled.length})</span>
            <ChevronDown size={15} className={`text-gray-400 transition-transform flex-shrink-0 ${open.shareholders ? "rotate-180" : ""}`} />
          </button>
          {open.shareholders && (
            <div className="border-t" style={{ borderColor: "var(--border)" }}>
              {enrolled.length === 0 ? (
                <p className="px-4 py-3 text-xs text-gray-400">No shareholders enrolled. Assign plots or use "Enroll Members".</p>
              ) : (
                <div className="divide-y" style={{ borderColor: "var(--border)" }}>
                  {[...enrolled].sort((a, b) => (a.shareholder?.member_number ?? 0) - (b.shareholder?.member_number ?? 0)).map((e: any) => {
                    const received = distByMember[e.shareholder_id] || 0;
                    const alreadyDist = received > 0;
                    return (
                      <div key={e.id} className="px-4 py-2.5 flex items-center gap-3">
                        <div className="flex-1 min-w-0">
                          <p className="text-xs font-semibold truncate" style={{ color: "#1a202c" }}><MemberLink type="shareholder" name={e.shareholder?.name} /></p>
                          <p className="text-[10px] text-gray-400">
                            EW#{e.shareholder?.member_number}
                            {alreadyDist && <span className="ml-1.5 text-green-600 font-semibold">· {fmtKES(received)} Earned from this project</span>}
                          </p>
                        </div>
                        {isAdmin && (
                          <div className="flex items-center gap-1.5 flex-shrink-0">
                            <button onClick={() => setConfirmUnenroll(e)}
                              className="flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-bold"
                              style={{ background: "#fef2f2", color: "#ef4444" }}>
                              <X size={10} /> Remove
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>}

        {/* Project Documents accordion — admin only */}
        {isAdmin && <div className="bg-white rounded-xl border overflow-hidden" style={{ borderColor: "var(--border)" }}>
          <button onClick={() => toggle("documents")} className="w-full flex items-center gap-3 px-4 py-3 hover:bg-gray-50">
            <div className="w-7 h-7 rounded-lg flex items-center justify-center flex-shrink-0" style={{ background: "#eef2ff" }}>
              <FileText size={14} color="#6366f1" />
            </div>
            <span className="font-bold text-sm flex-1 text-left" style={{ color: "#1a202c" }}>Project Documents</span>
            {!isAdmin && <span className="text-[10px] font-semibold text-gray-400 mr-1">View only</span>}
            <ChevronDown size={15} className={`text-gray-400 transition-transform flex-shrink-0 ${open.documents ? "rotate-180" : ""}`} />
          </button>
          {open.documents && (
            <div className="border-t p-4" style={{ borderColor: "var(--border)" }}>
              <DocumentsSection entityType="project" entityId={project.id} isAdmin={isAdmin} />
            </div>
          )}
        </div>}
      </div>

      {/* Modals */}
      {assignTarget && (
        <AssignPlotModal plot={assignTarget} projectName={project.project_name}
          shareholders={shareholders} clients={clients}
          onClose={() => setAssignTarget(null)} onSave={handleAssign} onUnassign={handleUnassign} />
      )}
      {addCoOwnerTarget && (
        <AddCoOwnerModal
          plot={addCoOwnerTarget}
          shareholders={shareholders}
          clients={clients}
          existingCoOwners={coOwnersMap[addCoOwnerTarget.id] ?? []}
          onClose={() => setAddCoOwnerTarget(null)}
          onDone={async () => { await load(); }}
        />
      )}
      {payTarget && (
        <PlotPaymentModal plot={payTarget}
          projectName={project.project_name}
          assignedName={assignedName(payTarget)}
          isAdmin={true}
          memberPhone={(() => {
            if (payTarget.assigned_to_type === "shareholder") return shareholders.find((s) => s.id === payTarget.assigned_to_id)?.phone;
            if (payTarget.assigned_to_type === "client") return clients.find((c) => c.id === payTarget.assigned_to_id)?.phone;
            return undefined;
          })()}
          onClose={() => setPayTarget(null)}
          onSave={(amt, method, ref, viaStk, phone, extras) => handlePayment(payTarget.id, amt, method, ref, viaStk, phone, extras)} />
      )}
      {editPlotTarget && (
        <EditPlotModal plot={editPlotTarget}
          onClose={() => setEditPlotTarget(null)}
          onSave={handleEditPlot} />
      )}
      {deletePlotTarget && (
        <DeleteConfirmModal
          title={`Delete ${deletePlotTarget.plot_number}?`}
          message="This will permanently delete the plot and all its payment records. This cannot be undone."
          onClose={() => setDeletePlotTarget(null)}
          onConfirm={handleDeletePlot} />
      )}
      {showEditProject && (
        <EditProjectModal project={project}
          onClose={() => setShowEditProject(false)}
          onSave={handleEditProject} />
      )}
      {showDeleteProject && (
        <DeleteConfirmModal
          title={`Delete "${project.project_name}"?`}
          message="This will permanently delete the project along with all plots, assignments, payments, enrollments, and profit distributions. This cannot be undone."
          onClose={() => setShowDeleteProject(false)}
          onConfirm={handleDeleteProject} />
      )}
      {showEnroll && (
        <EnrollMembersModal project={project} shareholders={shareholders} enrolled={enrolled}
          onClose={() => setShowEnroll(false)} onDone={load} />
      )}
      {showDistribute && (
        <DistributeProfitModal project={project} enrolled={enrolled} investors={projectInvestorsList} distributions={distributions}
          onClose={() => setShowDistribute(false)} onDone={load} />
      )}
      {distributeForMember && (
        <DeleteConfirmModal
          title={`Distribute profit to ${distributeForMember.shareholder?.name}?`}
          message={`They will receive ${fmtKESFull(enrolled.length > 0 ? Math.floor(remaining / enrolled.length) : 0)} (their equal share of the remaining ${fmtKESFull(remaining)}).`}
          onClose={() => setDistributeForMember(null)}
          onConfirm={() => handleDistributeToOne(distributeForMember)} />
      )}
      {confirmUnenroll && (
        <ConfirmModal
          title="Remove Enrolled Member"
          message={<>Remove <strong>{confirmUnenroll.shareholder?.name ?? "this member"}</strong> from <strong>{project.project_name}</strong>? Their profit distributions for this project will also be deleted.</>}
          confirmLabel="Remove"
          busy={unenrolling}
          onCancel={() => setConfirmUnenroll(null)}
          onConfirm={() => handleUnenroll(confirmUnenroll)}
        />
      )}
      {editDist && (
        <EditDistributionModal
          dist={editDist}
          onClose={() => setEditDist(null)}
          onSave={async (patch) => {
            await profitDistributionsApi.update(editDist.id, patch);
            logActivity({ category: "project", action: "update", description: `Profit distribution #${editDist.id} updated for project "${project.project_name}"`, meta: { dist_id: editDist.id } });
            setDistributions((prev) => prev.map((d) => d.id === editDist.id ? { ...d, ...patch } : d));
            setEditDist(null);
          }}
        />
      )}
      {confirmDeleteDist && (
        <ConfirmModal
          title="Delete Distribution"
          message={<>Delete the {!project.date_completed ? "estimated " : ""}profit of <strong>{fmtKESFull(Number(confirmDeleteDist.amount))}</strong> allocated to <strong>{confirmDeleteDist.investor_id ? confirmDeleteDist.investor?.name : confirmDeleteDist.shareholder?.name}</strong>?</>}
          confirmLabel="Delete"
          busy={deletingDistId === confirmDeleteDist.id}
          onCancel={() => setConfirmDeleteDist(null)}
          onConfirm={async () => {
            setDeletingDistId(confirmDeleteDist.id);
            try {
              await profitDistributionsApi.remove(confirmDeleteDist.id);
              logActivity({ category: "project", action: "delete", description: `Profit distribution #${confirmDeleteDist.id} of KES ${Number(confirmDeleteDist.amount).toLocaleString()} deleted from project "${project.project_name}"`, meta: { dist_id: confirmDeleteDist.id, project_id: project.id } });
              setDistributions((prev) => prev.filter((x) => x.id !== confirmDeleteDist.id));
            } finally {
              setDeletingDistId(null);
              setConfirmDeleteDist(null);
            }
          }}
        />
      )}
    </div>
  );
}

// ─── Projects Page ────────────────────────────────────────────────────────────

function ProjectsPage({ isAdmin = true, currentMemberId, currentMemberType }: { isAdmin?: boolean; currentMemberId?: number; currentMemberType?: string }) {
  const location = useLocation();
  const deepLink = (location.state as { projectId?: number; plotId?: number; openDebt?: boolean } | null) ?? {};

  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [dbReady, setDbReady] = useState(true);
  const [selected, setSelected] = useState<Project | null>(null);
  const [deepLinkPlotId, setDeepLinkPlotId] = useState<number | undefined>(deepLink.plotId);
  const [showCreate, setShowCreate] = useState(false);
  const [search, setSearch] = useState(() => { try { return new URLSearchParams(window.location.search).get("q") ?? ""; } catch { return ""; } });
  const [shareholders, setShareholders] = useState<Shareholder[]>([]);
  const [clients, setClients] = useState<Client[]>([]);
  const [plotCounts, setPlotCounts] = useState<Record<number, { total: number; allocated: number }>>({});
  const [openDebtProjectId, setOpenDebtProjectId] = useState<number | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [p, sh, cl] = await Promise.all([
        projectsApi.list(),
        shareholdersApi.list(),
        clientsApi.list(),
      ]);
      setProjects(p);
      setShareholders(sh);
      setClients(cl);
      setDbReady(true);

      // Load plot allocation counts for all projects
      const { data: allPlots } = await supabase.from("plots").select("project_id, status, assigned_to_id");
      if (allPlots) {
        const counts: Record<number, { total: number; allocated: number }> = {};
        for (const plot of allPlots) {
          if (!counts[plot.project_id]) counts[plot.project_id] = { total: 0, allocated: 0 };
          counts[plot.project_id].total++;
          if (plot.assigned_to_id || plot.status === "allocated" || plot.status === "sold") {
            counts[plot.project_id].allocated++;
          }
        }
        setPlotCounts(counts);
      }
    } catch (e: any) {
      if (e.message?.includes("schema cache") || e.message?.includes("does not exist")) setDbReady(false);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  // Auto-open project from deep-link (e.g. navigated from Allocated Plots card)
  useEffect(() => {
    if (!deepLink.projectId || projects.length === 0 || selected) return;
    const target = projects.find((p) => p.id === deepLink.projectId);
    if (target) {
      if (deepLink.openDebt) setOpenDebtProjectId(target.id);
      setSelected(target);
    }
  }, [projects, deepLink.projectId, deepLink.openDebt]);

  if (!dbReady) return (
    <div className="flex flex-col items-center justify-center h-full text-center px-8 py-12">
      <div className="w-16 h-16 rounded-2xl flex items-center justify-center mb-4" style={{ background: "#fef3c7" }}>
        <AlertCircle size={30} color="#d97706" />
      </div>
      <h2 className="font-bold text-lg mb-2" style={{ color: "#1a202c" }}>Database setup required</h2>
      <p className="text-sm text-gray-500 max-w-sm mb-4">
        The <code className="bg-gray-100 px-1 rounded text-xs">projects</code>, <code className="bg-gray-100 px-1 rounded text-xs">plots</code>, and <code className="bg-gray-100 px-1 rounded text-xs">project_shareholders</code> tables are missing.
        Run the SQL in your Supabase SQL Editor to set them up.
      </p>
      <button onClick={load} className="flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-bold text-white" style={{ background: "#22c55e" }}>
        <RefreshCw size={14} /> Retry
      </button>
    </div>
  );

  const filtered = projects.filter((p) =>
    !search || p.project_name.toLowerCase().includes(search.toLowerCase()) || p.location.toLowerCase().includes(search.toLowerCase())
  );

  const handleCreate = async (payload: Omit<Project, "id" | "created_at">) => {
    const p = await projectsApi.create(payload);
    logActivity({ category: "project", action: "create", description: `Project "${p.project_name}" created`, meta: { id: p.id } });
    await load();
    setSelected(p);
  };

  const COLOR = "#22c55e";

  return (
    <div className="flex h-full overflow-hidden">
      {/* Left list */}
      <div className={`flex flex-col ${selected ? "hidden md:flex" : "flex"} w-full md:w-72 flex-shrink-0 border-r bg-white overflow-hidden`}
        style={{ borderColor: "var(--border)" }}>
        <div className="px-4 py-3 border-b flex-shrink-0 flex items-center justify-between" style={{ borderColor: "var(--border)" }}>
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg flex items-center justify-center" style={{ background: "#f0fdf4" }}>
              <FolderOpen size={14} color={COLOR} />
            </div>
            <span className="font-bold text-sm" style={{ color: "#1a202c" }}>Projects</span>
            <span className="text-xs text-gray-400">({projects.length})</span>
          </div>
          {isAdmin && (
            <button onClick={() => setShowCreate(true)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold text-white"
              style={{ background: COLOR }}>
              <Plus size={12} /> New
            </button>
          )}
        </div>
        <div className="px-3 py-2 border-b flex-shrink-0" style={{ borderColor: "var(--border)" }}>
          <div className="relative">
            <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search projects…"
              className="w-full pl-8 pr-3 py-1.5 border rounded-lg text-xs focus:outline-none"
              style={{ borderColor: "var(--border)" }} />
          </div>
        </div>
        <div className="flex-1 overflow-y-auto p-3 pb-24 md:pb-3 space-y-2">
          {loading ? (
            <div className="flex justify-center py-8"><Loader2 size={20} className="animate-spin text-gray-300" /></div>
          ) : filtered.length === 0 ? (
            <div className="text-center py-8">
              <FolderOpen size={28} className="mx-auto mb-2 text-gray-200" />
              <p className="text-sm text-gray-400">{search ? "No projects match" : "No projects yet"}</p>
              {!search && isAdmin && <button onClick={() => setShowCreate(true)} className="mt-2 text-xs font-semibold" style={{ color: COLOR }}>+ Create first project</button>}
            </div>
          ) : filtered.map((p) => (
            <div key={p.id} role="button" tabIndex={0} onClick={() => { setOpenDebtProjectId(null); setSelected(p); }}
              onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { setOpenDebtProjectId(null); setSelected(p); } }}
              className="w-full text-left rounded-xl border p-3 hover:shadow-sm transition-all"
              style={{ borderColor: selected?.id === p.id ? COLOR : "#111827", background: selected?.id === p.id ? "#f0fdf4" : "#fff" }}>
              <div className="flex items-start justify-between gap-2">
                <div className="flex-1 min-w-0">
                  <p className="font-bold text-sm truncate" style={{ color: "#1a202c" }}>{p.project_name}</p>
                  <p className="text-[10px] text-gray-400 flex items-center gap-0.5 mt-0.5"><MapPin size={9} />{p.location || "No location"}</p>
                </div>
                <div className="flex flex-col items-end gap-1 flex-shrink-0">
                  <span className="text-xs font-bold" style={{ color: COLOR }}>{p.number_of_plots} Plot{p.number_of_plots !== 1 ? "s" : ""}</span>
                  {p.size_acres ? <span className="text-[9px] text-gray-400 font-semibold">{p.size_acres} Acres</span> : null}
                  <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-full"
                    style={p.date_completed
                      ? { background: "#f0fdf4", color: "#16a34a" }
                      : { background: "#eff6ff", color: "#2563eb" }}>
                    {p.date_completed ? "Completed" : "Active"}
                  </span>
                </div>
              </div>
              <div className="mt-2 flex justify-between">
                <div className="text-[10px] text-gray-500"><span className="font-semibold">Cost:</span> {fmtKESFull(Number(p.project_cost))}</div>
                <div className="text-[10px] text-gray-500"><span className="font-semibold">Profit:</span> {fmtKESFull(Number(p.net_profit))}</div>
              </div>

              {/* Plot allocation progress bar */}
              {(() => {
                const counts = plotCounts[p.id];
                const total = counts?.total ?? p.number_of_plots ?? 0;
                const allocated = counts?.allocated ?? 0;
                const available = Math.max(0, total - allocated);
                const pct = total > 0 ? Math.round((allocated / total) * 100) : 0;
                return total > 0 ? (
                  <div className="mt-2">
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-[9px] font-semibold text-gray-500">Plot Allocation</span>
                      <span className="text-[9px] font-bold" style={{ color: COLOR }}>{pct}%</span>
                    </div>
                    <div className="h-1.5 rounded-full overflow-hidden" style={{ background: "#e2e8f0" }}>
                      <div className="h-full rounded-full transition-all" style={{ width: `${pct}%`, background: COLOR }} />
                    </div>
                    <div className="flex justify-between mt-1">
                      <span className="text-[9px] text-gray-400">Sold: <span className="font-bold" style={{ color: "#16a34a" }}>{allocated}</span></span>
                      <span className="text-[9px] text-gray-400">Available: <span className="font-bold" style={{ color: "#2563eb" }}>{available}</span></span>
                      <span className="text-[9px] text-gray-400">Total: <span className="font-bold text-gray-600">{total}</span></span>
                    </div>
                  </div>
                ) : null;
              })()}

              {p.date_started && (
                <div className="mt-1 text-[9px] text-gray-400">
                  Started: {new Date(p.date_started).toLocaleDateString("en-KE", { day: "2-digit", month: "short", year: "numeric" })}
                  {p.date_completed && ` · Completed: ${new Date(p.date_completed).toLocaleDateString("en-KE", { day: "2-digit", month: "short", year: "numeric" })}`}
                </div>
              )}
              {isAdmin && (
                <button
                  onClick={(e) => { e.stopPropagation(); setOpenDebtProjectId(p.id); setSelected(p); }}
                  className="mt-2 w-full flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-[10px] font-bold text-white"
                  style={{ background: "#dc2626" }}
                >
                  <Eye size={11} /> View Debt Management
                </button>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Right detail */}
      <div className={`flex-1 overflow-hidden ${selected ? "flex" : "hidden md:flex"} flex-col`} style={{ background: "var(--background)" }}>
        {selected ? (
          <ProjectDetailView
            key={`${selected.id}-${openDebtProjectId === selected.id ? "debt" : "detail"}`}
            project={selected}
            onBack={() => setSelected(null)}
            onDeleted={() => { setSelected(null); load(); }}
            shareholders={shareholders}
            clients={clients}
            isAdmin={isAdmin}
            currentMemberId={currentMemberId}
            currentMemberType={currentMemberType}
            highlightPlotId={deepLinkPlotId}
            openDebtInitially={openDebtProjectId === selected.id}
            onUpdated={(updated) => {
              setSelected(updated);
              setProjects((prev) => prev.map((p) => p.id === updated.id ? updated : p));
            }}
          />
        ) : (
          <div className="flex flex-col items-center justify-center h-full text-center px-8">
            <div className="w-16 h-16 rounded-2xl flex items-center justify-center mb-4" style={{ background: "#f0fdf4" }}>
              <FolderOpen size={30} color={COLOR} />
            </div>
            <h3 className="font-bold text-base mb-1" style={{ color: "#1a202c" }}>Select a project</h3>
            <p className="text-sm text-gray-400">Click a project to manage plots, enroll members, and distribute profit.</p>
          </div>
        )}
      </div>

      {isAdmin && showCreate && (
        <CreateProjectModal onClose={() => setShowCreate(false)} onSave={handleCreate} />
      )}
    </div>
  );
}

export { ProjectsPage };
