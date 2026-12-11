import { projectId, publicAnonKey } from "../../utils/supabase/info";
import { supabase } from "@/lib/supabase";

const SMS_KEY = "sacco_sms_settings";
const EDGE_BASE = `https://${projectId}.supabase.co/functions/v1`;

// ─── Types ────────────────────────────────────────────────────────────────────

export interface SmsProviderConfig {
  provider: "africastalking" | "oramobile";
  africastalking: { apiKey: string; username: string; senderId: string };
  oramobile: { username: string; password: string; apiKey: string; senderId: string };
}

export interface SmsSettings {
  smsEnabled: boolean;
  providerConfig: SmsProviderConfig;
  smsTriggers: Record<string, boolean>;
  contributionDueDay: number;
  messageTemplates: Record<string, string>;
}

// ─── Trigger IDs ──────────────────────────────────────────────────────────────

export const SMS_TRIGGERS = {
  newUser:             "sms_new_user",
  contribReceipt:      "sms_contrib_receipt",
  plotAssigned:        "sms_plot_assigned",
  plotReceipt:         "sms_plot_receipt",
  // Contribution reminders (due on 10th of each month)
  reminder5d:          "sms_reminder_5d",
  reminder1d:          "sms_reminder_1d",
  reminderToday:       "sms_reminder_0d",
  // Plot payment reminders (due on deadline day each month)
  plotReminder5d:      "sms_plot_reminder_5d",
  plotReminder1d:      "sms_plot_reminder_1d",
  plotReminderToday:   "sms_plot_reminder_0d",
  passwordReminder:    "sms_password_reminder",
  // Arrears notice (sent manually with the Notify button)
  arrearsNotice:       "sms_arrears_notice",
  // Upcoming repayment reminder (Notify on an "Upcoming" row in the Arrears report)
  upcomingNotice:      "sms_upcoming_notice",
} as const;

// ─── Default message templates ────────────────────────────────────────────────

export const DEFAULT_TEMPLATES: Record<string, string> = {
  sms_new_user:
    "Welcome to Egemeo Ardhi, {name}! Your login phone: {phone}. Please login to the system and create a new password. Thank you",
  sms_contrib_receipt:
    "Dear {name}, your contribution of {amount} for {month} has been received on {datetime}. Thank you. - Egemeo Ardhi ",
  sms_plot_receipt:
    "Dear {name}, your plot payment of {amount} for plot {plotNo} has been received on {datetime}.{ref} Thank you. - Egemeo Ardhi",
  sms_plot_assigned:
    "Dear {name}, plot {plotNo} in {project} has been assigned to you. Total: {amount}. Welcome! - Egemeo Ardhi ",
  sms_password_reminder:
    "Dear {name}, your password is your phone number: {phone}. Please log in and change it. - Egemeo Ardhi ",
  // Contribution reminders (due 10th of every month)
  sms_reminder_5d:
    "Dear {name}, your {month} contribution is due in 5 days (10th). Pay on time to avoid late fees. - Egemeo Ardhi",
  sms_reminder_1d:
    "Dear {name}, your {month} contribution is due TOMORROW (10th). Please pay today to avoid being marked late. - Egemeo Ardhi",
  sms_reminder_0d:
    "Dear {name}, your {month} contribution is due TODAY (10th). Pay now to avoid being marked late. - Egemeo Ardhi",
  // Plot payment reminders (due on deadline day each month)
  sms_plot_reminder_5d:
    "Dear {name}, your plot {plotNumber} payment is due in 5 days ({deadlineDay}). Please pay to avoid late fees. - Egemeo Ardhi",
  sms_plot_reminder_1d:
    "Dear {name}, your plot {plotNumber} payment is due TOMORROW ({deadlineDay}). Please pay today. - Egemeo Ardhi",
  sms_plot_reminder_0d:
    "Dear {name}, your plot {plotNumber} payment is due TODAY ({deadlineDay}). Pay now to avoid being marked late. - Egemeo Ardhi",
  sms_arrears_notice:
    "Dear {name}, your monthly repayment of {amount} which was due on {dueDate} has an arrears of {arrears}. Please clear as soon as possible to avoid late payment penalty. Regards Egemeo",
  sms_upcoming_notice:
    "Dear {name}, your monthly repayment of {amount} for plot {plotNumber} is due on {dueDate}. Please pay on or before the due date to avoid arrears. Regards Egemeo",
};

/** First name only, e.g. "Tabitha Njeri" -> "Tabitha". */
export function firstNameOf(name: string | null | undefined): string {
  const full = String(name ?? "").trim();
  return full.split(/\s+/)[0] || full;
}

// Substitute {variable} placeholders in a template string.
// {name} is always the member's FIRST name in every SMS.
export function interpolate(template: string, vars: Record<string, string>): string {
  if ("name" in vars) vars = { ...vars, name: firstNameOf(vars.name) };
  return Object.entries(vars).reduce(
    (t, [key, val]) => t.replace(new RegExp(`\\{${key}\\}`, "g"), val),
    template,
  );
}

// ─── Defaults ─────────────────────────────────────────────────────────────────

function defaults(): SmsSettings {
  const triggers: Record<string, boolean> = {};
  Object.values(SMS_TRIGGERS).forEach((id) => { triggers[id] = true; });
  return {
    smsEnabled: true,
    providerConfig: {
      provider: "africastalking",
      africastalking: { apiKey: "", username: "", senderId: "EgemeoArdhi" },
      oramobile: { username: "", password: "", apiKey: "", senderId: "EgemeoArdhi" },
    },
    smsTriggers: triggers,
    contributionDueDay: 10,
    messageTemplates: {},
  };
}

// ─── Load / save ──────────────────────────────────────────────────────────────

export function mergeSmsSettings(saved: any): SmsSettings {
  const d = defaults();
  if (!saved || typeof saved !== "object") return d;
  return {
    ...d,
    ...saved,
    providerConfig: {
      ...d.providerConfig,
      ...(saved.providerConfig ?? {}),
      africastalking: { ...d.providerConfig.africastalking, ...(saved.providerConfig?.africastalking ?? {}) },
      oramobile: { ...d.providerConfig.oramobile, ...(saved.providerConfig?.oramobile ?? {}) },
    },
    smsTriggers: { ...d.smsTriggers, ...(saved.smsTriggers ?? {}) },
    messageTemplates: { ...(saved.messageTemplates ?? {}) },
  };
}

export function getSmsSettings(): SmsSettings {
  try {
    const stored = localStorage.getItem(SMS_KEY);
    if (!stored) return defaults();
    return mergeSmsSettings(JSON.parse(stored));
  } catch {
    return defaults();
  }
}

export function saveSmsSettings(s: SmsSettings) {
  localStorage.setItem(SMS_KEY, JSON.stringify(s));
}

/** Load from DB and cache to localStorage. Safe to call from any device/user. */
export async function loadSmsSettingsFromSupabase(): Promise<SmsSettings> {
  try {
    const { data } = await supabase
      .from("app_settings")
      .select("value")
      .eq("key", "sms_settings")
      .maybeSingle();
    if (data?.value) {
      const merged = mergeSmsSettings(data.value);
      saveSmsSettings(merged);
      return merged;
    }
  } catch { /* fall through */ }
  return getSmsSettings();
}

function credentialsMissing(s: SmsSettings): boolean {
  const p = s.providerConfig.provider;
  if (p === "oramobile") {
    const ora = s.providerConfig.oramobile;
    return (!ora.apiKey && (!ora.username || !ora.password));
  }
  const at = s.providerConfig.africastalking;
  return (!at.apiKey || !at.username);
}

// ─── Phone normalisation ──────────────────────────────────────────────────────

function normalisePhone(phone: string): string {
  return phone.trim()
    .replace(/\s+/g, "")
    .replace(/^\+254/, "254")
    .replace(/^07/, "2547")
    .replace(/^7(\d{8})$/, "2547$1");
}

// ─── Send ─────────────────────────────────────────────────────────────────────

export async function sendSms(
  phone: string,
  message: string,
  triggerId?: string,
  cfg?: SmsSettings,
): Promise<void> {
  // Use supplied cfg, or local cache — if credentials are missing, fetch from DB
  let s = cfg ?? getSmsSettings();
  if (credentialsMissing(s)) {
    s = await loadSmsSettingsFromSupabase();
  }
  if (!s.smsEnabled) throw new Error("SMS is disabled. Enable it in Settings → SMS Notifications.");
  const p = s.providerConfig.provider;
  if (p === "oramobile") {
    const ora = s.providerConfig.oramobile;
    if (!ora.apiKey && (!ora.username || !ora.password)) throw new Error("Oramobile credentials not configured. Go to Settings → SMS Notifications.");
  } else {
    const at = s.providerConfig.africastalking;
    if (!at.apiKey || !at.username) throw new Error("Africa's Talking credentials not configured. Go to Settings → SMS Notifications.");
  }
  if (triggerId && s.smsTriggers[triggerId] === false) throw new Error(`SMS trigger "${triggerId}" is disabled.`);

  const to = normalisePhone(phone);
  const res = await fetch(`${EDGE_BASE}/sms-send`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "apikey": publicAnonKey,
      "Authorization": `Bearer ${publicAnonKey}`,
    },
    body: JSON.stringify({ to, message, providerConfig: s.providerConfig }),
  });
  const data = await res.json().catch(() => ({ ok: false, error: res.statusText }));
  if (!res.ok || !data.ok) throw new Error(data.error ?? `SMS failed (${res.status})`);
  if (data.warning) throw new Error(data.warning);
}

export async function fetchAfricaTalkingBalance(username: string, apiKey: string): Promise<string> {
  const res = await fetch("/api/sms/balance", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, apiKey }),
  });
  const data = await res.json().catch(() => null) as { success?: boolean; balance?: unknown; error?: string } | null;
  if (!res.ok || !data?.success) {
    throw new Error(data?.error ?? `Could not retrieve account balance (${res.status})`);
  }
  if (typeof data.balance !== "string") {
    throw new Error("Africa's Talking returned an invalid account balance.");
  }
  return data.balance;
}

// ─── Message templates (use stored custom templates when available) ────────────

function getTpl(triggerId: string): string {
  try {
    const s = getSmsSettings();
    const custom = s.messageTemplates?.[triggerId];
    return (custom && custom.trim()) ? custom : (DEFAULT_TEMPLATES[triggerId] ?? "");
  } catch {
    return DEFAULT_TEMPLATES[triggerId] ?? "";
  }
}

export const smsTemplates = {
  newUser: (name: string, phone: string) =>
    interpolate(getTpl(SMS_TRIGGERS.newUser), { name, phone }),

  passwordReminder: (name: string, phone: string) =>
    interpolate(getTpl(SMS_TRIGGERS.passwordReminder), { name, phone }),

  contribReceipt: (name: string, amount: string, month: string, ref?: string) => {
    const datetime = new Date().toLocaleString("en-KE", {
      timeZone: "Africa/Nairobi", year: "numeric", month: "short",
      day: "numeric", hour: "2-digit", minute: "2-digit",
    });
    return interpolate(getTpl(SMS_TRIGGERS.contribReceipt), {
      name, amount, month, datetime,
      ref: ref ? ` Ref: ${ref}.` : "",
    });
  },

  plotAssigned: (name: string, plotNo: string, project: string, amount: string) =>
    interpolate(getTpl(SMS_TRIGGERS.plotAssigned), { name, plotNo, project, amount }),

  plotReceipt: (name: string, amount: string, plotNo: string, ref?: string) => {
    const datetime = new Date().toLocaleString("en-KE", {
      timeZone: "Africa/Nairobi", year: "numeric", month: "short",
      day: "numeric", hour: "2-digit", minute: "2-digit",
    });
    return interpolate(getTpl(SMS_TRIGGERS.plotReceipt), {
      name, amount, plotNo, datetime,
      ref: ref ? ` Ref: ${ref}.` : "",
    });
  },

  reminder: (name: string, month: string, daysUntil: number) => {
    const id = daysUntil === 0 ? SMS_TRIGGERS.reminderToday
             : daysUntil === 1 ? SMS_TRIGGERS.reminder1d
             :                   SMS_TRIGGERS.reminder5d;
    return interpolate(getTpl(id), { name, month, days: String(daysUntil) });
  },

  arrearsNotice: (name: string, amount: string, dueDate: string, arrears: string, plotNumber = "") =>
    interpolate(getTpl(SMS_TRIGGERS.arrearsNotice), { name, amount, dueDate, arrears, plotNumber }),

  upcomingNotice: (name: string, amount: string, dueDate: string, plotNumber = "") =>
    interpolate(getTpl(SMS_TRIGGERS.upcomingNotice), { name, amount, dueDate, plotNumber }),

  plotReminder: (name: string, plotNumber: string, deadlineDay: string, daysUntil: number) => {
    const id = daysUntil === 0 ? SMS_TRIGGERS.plotReminderToday
             : daysUntil === 1 ? SMS_TRIGGERS.plotReminder1d
             :                   SMS_TRIGGERS.plotReminder5d;
    return interpolate(getTpl(id), { name, plotNumber, deadlineDay, days: String(daysUntil) });
  },
};
