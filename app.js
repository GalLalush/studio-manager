(() => {
"use strict";

const cfg = window.CRM_CONFIG;
const app = document.getElementById("app");

/* ---------- עזרים ---------- */

// בונה אלמנטים. טקסט תמיד נכנס כטקסט ולא כ-HTML.
function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "class") el.className = v;
    else if (k === "value") el.value = v;
    else if (k === "checked" || k === "disabled" || k === "hidden") el[k] = !!v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  el.append(...kids.flat(3).filter((x) => x != null && x !== false));
  return el;
}

let toastTimer;
function toast(text) {
  const t = document.getElementById("toast");
  // הודעה חייבת לשבת בתוך חלון פתוח, אחרת הוא מכסה אותה
  (([...document.querySelectorAll("dialog[open]")].pop()) || document.body).append(t);
  t.textContent = text;
  t.classList.add("on");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("on"), 3200);
}

const fmt = (d) => (d ? d.split("-").reverse().join(".") : "");
const today = () => {
  const d = new Date();
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0")].join("-");
};

function cleanUrl(raw) {
  let s = raw.trim();
  if (!s) return null;
  if (!/^[a-z][a-z0-9+.-]*:/i.test(s) || /^[^/:]+:\d/.test(s)) s = "https://" + s;
  let u;
  try { u = new URL(s); } catch { throw new Error("bad"); }
  if (!/^https?:$/.test(u.protocol) || !u.hostname.includes(".")) throw new Error("bad");
  return s;
}

const ERR = {
  already_exists: "כבר קיים שם או מייל כזה.",
  bad_email: "כתובת המייל לא תקינה.",
  missing_email: "צריך קודם למלא מייל.",
  missing_name: "חסר שם.",
  forbidden: "אין לך הרשאה לפעולה הזו.",
  no_access: "אין לך גישה למערכת. צריך לפנות לגל.",
  not_signed_in: "ההתחברות פגה. צריך להיכנס מחדש.",
  invite_invalid: "הקישור פג או שכבר השתמשו בו. צריך לבקש קישור חדש.",
  weak_password: "הסיסמה צריכה להיות באורך 8 תווים לפחות. אם היא ארוכה מספיק, כדאי לבחור סיסמה פחות נפוצה.",
  editor_not_advanced: "העורך הזה לא עושה אדוונס ופרימיום. צריך לבחור עורך אחר או לשנות את סוגי הסרטונים.",
  too_many_videos: "יש יותר סרטונים ברשימה מהכמות שנקבעה בפרויקט.",
  split_same: "אותו עורך מופיע פעמיים בפרויקט. צריך לבחור עורך אחר.",
  split_too_big: "אצל העורכים הנוספים יש יותר סרטונים מסוג מסוים ממה שיש בפרויקט. צריך קודם לעדכן את החלוקה בין העורכים.",
  split_all: "לעורך הראשי צריך להישאר לפחות סרטון אחד. אם הכול עובר לעורך אחר, פשוט מחליפים את העורך.",
  "42501": "אין לך הרשאה לפעולה הזו.",
  "23503": "אי אפשר למחוק, כי יש פרויקטים שמשתמשים בזה.",
  "23505": "כבר קיים שם כזה.",
};
const say = (e) => ERR[e && e.message] || ERR[e && e.code] || "משהו השתבש. כדאי לבדוק את החיבור לאינטרנט ולנסות שוב.";

/* ---------- חיבור ---------- */

// "להישאר מחובר": הכניסה נשמרת במכשיר. אחרת היא נמחקת כשסוגרים את הדפדפן.
const KEEP = "studio.keep";
const store = {
  getItem: (k) => sessionStorage.getItem(k) ?? localStorage.getItem(k),
  setItem: (k, v) => {
    const keep = localStorage.getItem(KEEP) === "1";
    (keep ? localStorage : sessionStorage).setItem(k, v);
    (keep ? sessionStorage : localStorage).removeItem(k);
  },
  removeItem: (k) => { sessionStorage.removeItem(k); localStorage.removeItem(k); },
};
const sb = supabase.createClient(cfg.url, cfg.key, {
  auth: { storage: store, storageKey: "studio.session", detectSessionInUrl: false },
});

const must = ({ data, error }) => { if (error) throw error; return data; };

async function api(action, body = {}) {
  const { data } = await sb.auth.getSession();
  const r = await fetch(cfg.url + "/functions/v1/api", {
    method: "POST",
    headers: {
      "Content-Type": "application/json", apikey: cfg.key,
      ...(data.session ? { Authorization: "Bearer " + data.session.access_token } : {}),
    },
    body: JSON.stringify({ action, ...body }),
  });
  const out = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(out.error || "server_error"), { code: out.error });
  return out;
}

async function allRows(make) {
  const rows = [];
  for (let from = 0; ; from += 1000) {
    const page = must(await make().range(from, from + 999));
    rows.push(...page);
    if (page.length < 1000) return rows;
  }
}

/* ---------- טפסים וחלונות ---------- */

// מריץ פעולה של טופס: נועל את הכפתור ומציג שגיאה במקום
function submit(fn) {
  return async (ev) => {
    ev.preventDefault();
    const f = ev.currentTarget;
    const b = f.querySelector("[type=submit]"), err = f.querySelector(".err");
    err.textContent = "";
    b.disabled = true;
    try { await fn(f); }
    catch (e) { console.error(e); err.textContent = e.show || say(e); }
    finally { b.disabled = false; }
  };
}
const show = (text) => Object.assign(new Error(text), { show: text });

const field = (label, input, cls) => h("label", { class: "field " + (cls || "") }, h("span", {}, label), input);

function dialog(cls, content) {
  const d = h("dialog", { class: cls }, content);
  d.addEventListener("close", () => {
    const t = document.getElementById("toast");
    if (d.contains(t)) document.body.append(t);
    d.remove();
  });
  document.body.append(d);
  d.showModal();
  return d;
}

function ask(title, text, action, danger) {
  return new Promise((done) => {
    let yes = false;
    const d = dialog("pop", h("form", { method: "dialog" },
      h("h2", {}, title), h("p", {}, text),
      h("div", { class: "row" },
        h("button", { class: "btn " + (danger ? "danger" : "main"), onclick: () => { yes = true; } }, action),
        h("button", { class: "btn" }, "ביטול"))));
    d.addEventListener("close", () => done(yes));
  });
}

function showSecret(title, text, value) {
  const inp = h("input", { type: "text", dir: "ltr", readonly: true, value, "aria-label": title, onfocus: () => inp.select() });
  const d = dialog("pop", h("form", { method: "dialog" },
    h("h2", {}, title), h("p", {}, text),
    h("div", { class: "copy" }, inp, h("button", { type: "button", class: "btn main", onclick: async () => {
      try { await navigator.clipboard.writeText(value); toast("הועתק"); } catch { inp.select(); toast("אפשר להעתיק את הטקסט המסומן"); }
    } }, "העתקה")),
    h("button", { class: "btn" }, "סגירה")));
  return d;
}
const inviteUrl = (t) => location.origin + location.pathname + "#invite=" + t;

/* ---------- כניסה ---------- */

function loginView(note) {
  app.replaceChildren(h("div", { class: "gate" }, h("form", { onsubmit: submit(async (f) => {
    localStorage.setItem(KEEP, f.keep.checked ? "1" : "0");
    const { error } = await sb.auth.signInWithPassword({ email: f.email.value.trim(), password: f.password.value });
    if (error) throw error.code === "invalid_credentials" ? show("המייל או הסיסמה לא נכונים.") : error;
    await start();
  }) },
    h("h1", {}, "הסטודיו"),
    note && h("p", {}, note),
    field("מייל", h("input", { type: "email", name: "email", dir: "ltr", autocomplete: "username", required: true })),
    field("סיסמה", h("input", { type: "password", name: "password", dir: "ltr", autocomplete: "current-password", required: true })),
    h("label", { class: "check" }, h("input", { type: "checkbox", name: "keep", checked: localStorage.getItem(KEEP) !== "0" }), "להישאר מחובר במכשיר הזה"),
    h("p", { class: "err", role: "alert" }),
    h("button", { class: "btn main", type: "submit" }, "כניסה"),
    h("p", {}, "שכחת סיסמה? המנהל יכול לשלוח לך קישור חדש."))));
}

async function inviteView(token) {
  let info;
  try { info = await api("invite_info", { token }); }
  catch (e) {
    if (e.code === "invite_invalid") history.replaceState(null, "", location.pathname);
    return loginView(say(e));
  }
  app.replaceChildren(h("div", { class: "gate" }, h("form", { onsubmit: submit(async (f) => {
    if (f.p1.value !== f.p2.value) throw show("שתי הסיסמאות לא זהות.");
    await api("invite_accept", { token, password: f.p1.value });
    history.replaceState(null, "", location.pathname);
    localStorage.setItem(KEEP, f.keep.checked ? "1" : "0");
    must(await sb.auth.signInWithPassword({ email: info.email, password: f.p1.value }));
    await start();
  }) },
    h("h1", {}, info.existing ? "קביעת סיסמה חדשה" : (info.name ? `שלום ${info.name}` : "ברוכים הבאים")),
    h("p", {}, "הכניסה לאתר היא עם המייל והסיסמה שנקבעת כאן."),
    field("מייל", h("input", { type: "email", dir: "ltr", value: info.email, readonly: true, autocomplete: "username" })),
    field("סיסמה (8 תווים לפחות)", h("input", { type: "password", name: "p1", dir: "ltr", minlength: 8, maxlength: 72, autocomplete: "new-password", required: true })),
    field("אותה סיסמה שוב", h("input", { type: "password", name: "p2", dir: "ltr", autocomplete: "new-password", required: true })),
    h("label", { class: "check" }, h("input", { type: "checkbox", name: "keep", checked: true }), "להישאר מחובר במכשיר הזה"),
    h("p", { class: "err", role: "alert" }),
    h("button", { class: "btn main", type: "submit" }, "כניסה לאתר"))));
}

async function signOut() {
  S.me = null;
  stopLive();
  await sb.auth.signOut({ scope: "local" });
  loginView();
}

function accountDialog() {
  const d = dialog("pop", h("form", { onsubmit: submit(async (f) => {
    must(await sb.auth.updateUser({ password: f.pw.value }));
    d.close(); toast("הסיסמה הוחלפה");
  }) },
    h("h2", {}, S.me.name || S.me.email),
    h("p", { class: "sub" }, `${S.me.email}`),
    field("סיסמה חדשה (8 תווים לפחות)", h("input", { type: "password", name: "pw", dir: "ltr", minlength: 8, maxlength: 72, autocomplete: "new-password", required: true })),
    h("p", { class: "err", role: "alert" }),
    h("div", { class: "row" },
      h("button", { class: "btn main", type: "submit" }, "החלפת סיסמה"),
      h("button", { class: "btn", type: "button", onclick: () => { d.close(); signOut(); } }, "יציאה מהאתר"),
      h("button", { class: "btn", type: "button", onclick: () => d.close() }, "סגירה"))));
}

/* ---------- מצב ונתונים ---------- */

const STYLES = { basic: "בייסיק", classic: "קלאסיק", advanced: "אדוונס", premium: "פרימיום" };
const STYLE_KEYS = Object.keys(STYLES);
const TABLES = {
  staff: "created_at", suppliers: "created_at", client_prices: "id", editor_rates: "style",
  photographer_rates: "pack", clients: "id", projects: "id", settings: "id",
};
const noFilter = () => ({ editor: "", photographer: "", supplier: "", style: "", stage: "" });
const S = {
  me: null, page: "clients", draw: () => {}, stamp: "",
  staff: [], suppliers: [], client_prices: [], editor_rates: [], photographer_rates: [], clients: [], projects: [], settings: [],
  month: null, allMonths: false, q: "", f: noFilter(),
  person: { editor: null, photographer: null }, unfolded: {}, work: "open", pay: "due", year: false, ownShoots: false,
};

// טוען הכול. מחזיר true אם משהו השתנה מאז הפעם הקודמת.
async function load() {
  const me = must(await sb.rpc("my_work"));
  if (!me) throw new Error("no_access");
  const next = { me };
  if (me.is_admin) {
    const names = Object.keys(TABLES);
    const got = await Promise.all(names.map((t) => allRows(() => {
      const q = sb.from(t).select("*").order(TABLES[t]);
      return t === "photographer_rates" ? q.order("style") : TABLES[t] === "created_at" ? q.order("id") : q;
    })));
    names.forEach((t, i) => { next[t] = got[i]; });
  }
  const stamp = JSON.stringify(next);
  const changed = stamp !== S.stamp;
  Object.assign(S, next, { stamp });
  return changed;
}
const sync = async () => { await load(); S.draw(); };

// כל שינוי של מישהו אחר מגיע כהודעה ריקה, ואז טוענים מחדש. יש גם בדיקה פעם בדקה, למקרה שהחיבור החי נפל.
let channel, timer, soon;
let busy = false, again = false;
async function refresh() {
  if (!S.me || document.hidden) return;
  if (busy) { again = true; return; }
  busy = true;
  try { if (await load() && S.me && S.page !== "settings" && !app.contains(document.activeElement?.closest?.("select"))) S.draw(); }
  catch (e) { console.error(e); if (e.message === "no_access") signOut(); }
  busy = false;
  if (again) { again = false; refresh(); }
}
async function startLive() {
  stopLive();
  timer = setInterval(refresh, 60000);
  try {
    await sb.realtime.setAuth();
    channel = sb.channel("studio", { config: { private: true } })
      .on("broadcast", { event: "changed" }, () => { clearTimeout(soon); soon = setTimeout(refresh, 400); })
      .subscribe();
  } catch (e) { console.error(e); }
}
function stopLive() {
  clearInterval(timer);
  if (channel) sb.removeChannel(channel);
  channel = null;
}
document.addEventListener("visibilitychange", refresh);

// עלתה גרסה חדשה של האתר: דף שנשאר פתוח מציע לרענן
const VERSION = document.querySelector('script[src^="app.js"]').getAttribute("src");
async function checkVersion() {
  if (document.hidden || document.querySelector(".newver")) return;
  try {
    const html = await (await fetch(location.pathname, { cache: "no-store" })).text();
    const live = html.match(/app\.js\?v=\d+/);
    if (live && live[0] !== VERSION) document.body.prepend(h("div", { class: "newver", role: "status" }, "יש גרסה חדשה של המערכת.",
      h("button", { type: "button", class: "btn small", onclick: () => location.reload() }, "רענון")));
  } catch { /* אין רשת, ננסה שוב */ }
}
setInterval(checkVersion, 300000);
document.addEventListener("visibilitychange", checkVersion);

const by = (list, id) => list.find((x) => x.id === id);
const clientOf = (p) => by(S.clients, p.client_id) || { name: "", occupation: "", phone: "" };
const nameOf = (id) => by(S.staff, id)?.name || "";
const supplierOf = (id) => by(S.suppliers, id)?.name || "";
const editors = () => S.staff.filter((s) => s.kind === "editor");
const photographers = () => S.staff.filter((s) => s.kind === "photographer");
const he = (a, b) => a.localeCompare(b, "he");

const money = (n) => (n == null ? "" : new Intl.NumberFormat("he-IL", { maximumFractionDigits: 2 }).format(n) + " ₪");
const sum = (list, f) => list.reduce((t, x) => t + (Number(f(x)) || 0), 0);
const round = (n) => Math.round(n * 100) / 100;
const withVat = (p) => round(p.price * (1 + p.vat / 100));
const plusDays = (d, n) => {
  const x = new Date(d + "T12:00:00Z");
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
};
const thisMonth = () => today().slice(0, 8) + "01";
const shiftMonth = (m, n) => {
  const [y, k] = m.split("-").map(Number);
  return new Date(Date.UTC(y, k - 1 + n, 1)).toISOString().slice(0, 10);
};
const monthName = (m) => new Date(m + "T12:00:00Z").toLocaleDateString("he-IL", { month: "long", year: "numeric", timeZone: "UTC" });
const n = (p, s) => p["n_" + s];
const classified = (p) => STYLE_KEYS.reduce((t, s) => t + n(p, s), 0);
const stylesText = (p) => STYLE_KEYS.filter((s) => n(p, s)).map((s) => `${n(p, s)} ${STYLES[s]}`).join(", ");

/* חלוקה לעורכים נוספים: לעורך הראשי נשאר תמיד מה שלא חולק */
const total4 = (x) => STYLE_KEYS.reduce((t, s) => t + (n(x, s) || 0), 0);
const rest = (p) => {
  const l = p.split || [];
  return { ...p, videos_total: p.videos_total - sum(l, total4), ...Object.fromEntries(STYLE_KEYS.map((s) => ["n_" + s, n(p, s) - sum(l, (x) => n(x, s))])) };
};
const shareWork = (p, x) => ({ edited_url: null, edited_at: null, videos: [], links: [], notes: "", ...p.split_work?.[x.editor_id] });
const edited = (p) => !!p.edited_at && (p.split || []).every((x) => shareWork(p, x).edited_at);
const editedOn = (p) => (edited(p) ? [p.edited_at, ...p.split.map((x) => shareWork(p, x).edited_at)].map((d) => new Date(d).toISOString().slice(0, 10)).sort().pop() : null);
const hasEditor = (p, id) => p.editor_id === id || p.split.some((x) => x.editor_id === id);
const editorNames = (p) => [p.editor_id, ...p.split.map((x) => x.editor_id)].map(nameOf).filter(Boolean);
const folders = (p) => [{ who: nameOf(p.editor_id), url: p.edited_url, videos: p.videos }, ...p.split.map((x) => ({ who: nameOf(x.editor_id), url: shareWork(p, x).edited_url, videos: shareWork(p, x).videos }))];
const folderLinks = (p, name) => folders(p).filter((x) => x.url).map((x, i) => link(x.url, i || p.split.length ? `${name}, ${x.who || "עורך ראשי"}` : name));
const splitPay = (x) => (x.pay_manual ? x.pay : listEditor(x));

// מחירון, לתצוגה לפני שמירה. הסכום שנשמר מחושב במסד הנתונים.
const unitPrice = (sup, total, s) => {
  const pack = total >= 10 ? 10 : 5;
  const at = (id) => S.client_prices.find((x) => x.supplier_id === id && x.pack === pack && x.style === s);
  return Number((at(sup) || at(null))?.price || 0);
};
const listPrice = (p) => round(sum(STYLE_KEYS, (s) => n(p, s) * unitPrice(p.supplier_id, p.videos_total, s)));
const listEditor = (p) => round(sum(STYLE_KEYS, (s) => n(p, s) * (S.editor_rates.find((r) => r.style === s)?.price || 0)));
const listPhotographer = (p) =>
  S.photographer_rates.find((r) => r.pack === p.videos_total && n(p, r.style) === p.videos_total)?.price ?? null;

/* ---------- שלבים ---------- */

const creativeSet = (p) => p.no_creative || !!p.creative_on || !!p.creative_url;
const creativeDone = (p) => p.no_creative || !!p.creative_url || (!!p.creative_on && p.creative_on < today());
const shootSet = (p) => !!p.shoot_on || !!p.raw_url;
const shot = (p) => !!p.raw_url || (!!p.shoot_on && plusDays(p.shoot_on, p.shoot_days - 1) < today());
const late = (p) => !!p.deadline && p.deadline < today() && !edited(p);
const closed = (p) => edited(p) && p.paid;

// שם השלב, איך בודקים שעבר, ומה מחכים לו כשהוא הבא בתור
const STEPS = [
  ["קריאייטיב תואם", creativeSet, "לתאם קריאייטיב"],
  ["קריאייטיב", creativeDone, "מחכה לקריאייטיב"],
  ["צילום תואם", shootSet, "לתאם צילום"],
  ["צולם", shot, "מחכה לצילום"],
  ["חומרים עלו", (p) => !!p.raw_url, "מחכה לחומרים"],
  ["עורך שובץ", (p) => !!p.editor_id, "לשבץ עורך"],
  ["נערך", edited, "בעריכה"],
  ["שולם", (p) => p.paid, "מחכה לתשלום"],
];
const stageOf = (p) => (STEPS.find(([, ok]) => !ok(p)) || [, , "הושלם"])[2];

const FILTERS = {
  no_creative: ["לא תואם קריאייטיב", (p) => !creativeSet(p)],
  creative: ["לא עבר קריאייטיב", (p) => !creativeDone(p)],
  no_shoot: ["לא תואם צילום", (p) => !shootSet(p)],
  shoot: ["לא צולם", (p) => !shot(p)],
  raw: ["צולם וחסרים חומרים", (p) => shot(p) && !p.raw_url],
  editor: ["מחכה לשיבוץ עורך", (p) => !!p.raw_url && !p.editor_id && !edited(p)],
  editing: ["בעריכה", (p) => !!p.raw_url && !!p.editor_id && !edited(p)],
  late: ["עריכה באיחור", late],
  unpaid: ["לא שולם", (p) => !p.paid],
};

/* ---------- חלקים משותפים ---------- */

const none = (t) => h("span", { class: "none" }, t || "אין");
const link = (url, text) => h("a", { class: "open", href: url, target: "_blank", rel: "noopener noreferrer" }, text);
const linkOr = (url, text) => (url ? link(url, text) : none());
const td = (label, cls, ...kids) => h("td", { "data-l": label, class: cls }, ...kids);
const date = (d, cls) => (d ? h("span", { class: "date " + (cls || "") }, fmt(d)) : none());
const chips = (p) => {
  const miss = p.videos_total - classified(p);
  return [STYLE_KEYS.filter((s) => n(p, s)).map((s) => h("span", { class: "chip s-" + s }, `${n(p, s)} ${STYLES[s]}`)),
    miss > 0 && h("span", { class: "chip miss" }, miss === p.videos_total ? "לבחור סוגים" : `חסר סוג ל-${miss}`)];
};
const deadlineTone = (p) => {
  if (edited(p) || !p.deadline) return "";
  if (p.deadline < today()) return "late";
  return p.deadline <= plusDays(today(), 2) ? "near" : "";
};
const deadlineCell = (p) => (p.deadline
  ? [date(p.deadline, deadlineTone(p)), deadlineTone(p) && h("small", { class: deadlineTone(p) }, p.deadline < today() ? "באיחור" : p.deadline === today() ? "היום" : "מתקרב")]
  : none(p.shoot_on === undefined || p.shoot_on ? "אין" : "אחרי תיאום צילום"));
const track = (p) => {
  const now = stageOf(p);
  const next = STEPS.findIndex(([, ok]) => !ok(p));
  const title = STEPS.map(([t, ok]) => (ok(p) ? "✓ " : "○ ") + t).join("\n");
  return h("div", { class: "track", title },
    h("b", { class: next === -1 ? "ok" : "" }, now),
    h("div", { class: "bars", role: "img", "aria-label": `עבר ${STEPS.filter(([, ok]) => ok(p)).length} מתוך ${STEPS.length} שלבים` },
      STEPS.map(([, ok], i) => h("i", { class: ok(p) ? "on" : i === next ? "next" : "" }))));
};
const empty = (text, ...more) => h("div", { class: "sheet" }, h("div", { class: "empty" }, h("p", {}, text), ...more));
const select = (label, value, options, onchange, cls) => {
  const el = h("select", { "aria-label": label, class: cls, onchange: () => onchange(el.value) },
    options.map(([v, t, off]) => h("option", { value: v, disabled: off }, t)));
  el.value = value ?? "";
  return el;
};
const words = (q) => q.toLowerCase().split(/\s+/).filter(Boolean);
const matches = (q, ...text) => { const t = text.join(" ").toLowerCase(); return words(q).every((w) => t.includes(w)); };
const searchBox = (placeholder) => {
  const el = h("input", { type: "search", class: "search", placeholder, "aria-label": placeholder, value: S.q, oninput: () => { S.q = el.value; S.draw(); } });
  return el;
};
function monthNav(all) {
  const box = h("div", { class: "months" });
  const set = (m) => { S.month = m; S.allMonths = false; draw(); S.draw(); };
  const draw = () => box.replaceChildren(...[
    h("button", { type: "button", class: "btn", "aria-label": "החודש הקודם", onclick: () => set(shiftMonth(S.month, -1)) }, "→"),
    h("b", {}, S.allMonths && all ? "כל החודשים" : monthName(S.month)),
    h("button", { type: "button", class: "btn", "aria-label": "החודש הבא", onclick: () => set(shiftMonth(S.month, 1)) }, "←"),
    (S.month !== thisMonth() || (S.allMonths && all)) && h("button", { type: "button", class: "btn", onclick: () => set(thisMonth()) }, "החודש"),
    all && !S.allMonths && h("button", { type: "button", class: "btn", onclick: () => { S.allMonths = true; draw(); S.draw(); } }, "כל החודשים"),
  ].filter(Boolean));
  draw();
  return box;
}
const segments = (items, value, set) => h("div", { class: "seg", role: "group" }, items.map(([v, t]) =>
  h("button", { type: "button", "aria-pressed": String(v === value), onclick: () => set(v) }, t)));

// ספק שמקבל חשבונית אחת על כל הלקוחות שלו: הלקוחות מרוכזים בקטגוריה נפתחת עם סכום כולל
const oneInvoice = (p) => (by(S.suppliers, p.supplier_id)?.one_invoice ? p.supplier_id : "");
const net = (list) => round(sum(list, (p) => p.price));
const gross = (list) => round(sum(list, (p) => p.price * (1 + p.vat / 100)));
const count = (k, one, many) => (k === 1 ? one : `${k} ${many}`);
function fold(key, title, sub, total, body, force) {
  const d = h("details", { class: "fold", open: force || S.unfolded[key] },
    h("summary", {}, h("span", { class: "id" }, h("b", {}, title), h("small", {}, sub)), h("span", { class: "total" }, total)), body);
  if (!force) d.addEventListener("toggle", () => { S.unfolded[key] = d.open; });
  return d;
}

// שמירה מהירה מתוך הטבלה
async function patch(id, row, done) {
  try {
    const got = must(await sb.from("projects").update(row).eq("id", id).select("id"));
    if (!got.length) throw new Error("forbidden");
    toast(done || "נשמר");
  } catch (e) { console.error(e); toast(say(e)); }
  await sync().catch((e) => { console.error(e); toast(say(e)); });
}
const saveRow = async (table, id, row) => {
  const got = must(id ? await sb.from(table).update(row).eq("id", id).select("id") : await sb.from(table).insert(row).select("id"));
  if (!got.length) throw new Error("forbidden");
  return got[0].id;
};

/* ---------- מסגרת ---------- */

const PAGES = {
  clients: ["לקוחות", clientsPage], projects: ["פרויקטים", projectsPage],
  editor: ["עורכים", (m) => teamPage(m, "editor")], photographer: ["צלמים", (m) => teamPage(m, "photographer")],
  payments: ["תשלומים", paymentsPage], business: ["ניהול עסק", businessPage], settings: ["הגדרות", settingsPage],
};
function go(page) { S.page = page; S.q = ""; S.f = noFilter(); sessionStorage.setItem("studio.page", page); render(); scrollTo(0, 0); }

function render() {
  const main = h("main");
  const admin = S.me.is_admin;
  app.replaceChildren(
    h("div", { class: "top" }, h("div", { class: "in" },
      h("h1", {}, "הסטודיו"),
      h("nav", {}, admin && Object.entries(PAGES).map(([id, [t]]) =>
        h("button", { "aria-current": S.page === id && "page", onclick: () => go(id) }, t))),
      h("button", { class: "me", onclick: accountDialog }, S.me.name))),
    main);
  if (admin) PAGES[S.page][1](main); else myPage(main);
  main.classList.add("p-" + (admin ? S.page : "mine"));
}

/* ---------- לקוחות ---------- */

function clientsPage(main) {
  const tally = h("span", { class: "count", "aria-live": "polite" }), box = h("div");
  const pick = (k, label, opts) => select(label, S.f[k], [["", label], ...opts], (v) => { S.f[k] = v; S.draw(); });
  S.draw = () => {
    const byClient = Map.groupBy(S.projects, (p) => p.client_id);
    const f = S.f;
    // לקוח שייך לספק של הפרויקט האחרון שלו
    const latest = (c) => (byClient.get(c.id) || []).reduce((a, p) => (!a || p.month > a.month || (p.month === a.month && p.created_at > a.created_at) ? p : a), null);
    const supplierGroup = (c) => { const p = latest(c); return p && oneInvoice(p) ? supplierOf(p.supplier_id) : ""; };
    const list = S.clients.map((c) => {
      const mine = (byClient.get(c.id) || []).filter((p) => (!f.editor || hasEditor(p, f.editor)) && (!f.stage || (!closed(p) && FILTERS[f.stage][1](p))));
      return { c, open: mine.filter((p) => !closed(p) || f.editor).sort((a, b) => (a.deadline || "9") < (b.deadline || "9") ? -1 : 1), hit: mine.length };
    }).filter((x) => matches(S.q, x.c.name, x.c.phone, x.c.email, x.c.tax_id, x.c.occupation, supplierGroup(x.c)) && ((!f.editor && !f.stage) || x.hit))
      .sort((a, b) => he(a.c.name, b.c.name));
    tally.textContent = "";
    if (!list.length) {
      return box.replaceChildren(S.clients.length ? empty("אין לקוחות שמתאימים לחיפוש ולסינון.")
        : empty("עוד אין לקוחות. מוסיפים לקוח, ומתוכו פותחים פרויקט.", h("button", { class: "btn main", onclick: () => clientPanel(null) }, "הוספת הלקוח הראשון")));
    }
    const groups = Map.groupBy(list, ({ c }) => { const p = latest(c); return p ? oneInvoice(p) : ""; });
    // הלקוחות של ספק עם חשבונית אחת לא מופיעים כאן אחד אחד, אלא רק הספק עצמו. הפירוט במסך הפרויקטים.
    const rows = [...(groups.get("") || []), ...S.suppliers.filter((s) => groups.has(s.id)).map((s) => ({ s, c: { name: s.name }, clients: groups.get(s.id).length }))]
      .sort((a, b) => he(a.c.name, b.c.name));
    tally.textContent = S.q || f.editor || f.stage ? `נמצאו ${rows.length}` : count(rows.length, "לקוח אחד", "לקוחות");
    box.replaceChildren(clientTable(rows));
  };
  const openSupplier = (s) => {
    const q = S.q;
    go("projects");
    Object.assign(S, { q: matches(q, s.name) ? "" : q, allMonths: false });
    S.f.supplier = s.id;
    render();
  };
  const clientTable = (list) => {
    const f = S.f;
    let letter = "";
    return h("div", { class: "sheet" }, h("table", {},
      h("thead", {}, h("tr", {}, ["לקוח", "הצטרף", "טלפון", "מייל", "ח.פ / ת.ז", f.editor || f.stage ? "פרויקטים מתאימים" : "פרויקטים פתוחים", ""].map((t, i) => h("th", { class: i ? "" : "who" }, t)))),
      h("tbody", {}, list.map(({ c, open, s, clients }) => {
        const first = c.name.trim()[0].toUpperCase();
        const head = first !== letter && h("tr", { class: "letter" }, h("td", { colspan: 7 }, letter = first));
        if (s) {
          const all = S.projects.filter((p) => p.supplier_id === s.id), due = all.filter((p) => !p.paid), live = all.filter((p) => !closed(p)).length;
          return [head, h("tr", { class: "group" }, h("td", { class: "who" }, h("button", { type: "button", onclick: () => openSupplier(s) }, h("b", {}, s.name), h("span", {}, count(clients, "לקוח אחד", "לקוחות") + ", חשבונית אחת"))),
            h("td", { class: "full", colspan: 5 }, count(live, "פרויקט פתוח אחד", "פרויקטים פתוחים") + " · נשאר לתשלום ", h("b", {}, money(gross(due))), " כולל מע״מ"),
            td("", "full end", h("button", { type: "button", class: "btn small", onclick: () => openSupplier(s) }, "לכל הלקוחות והפרויקטים")))];
        }
        return [head, h("tr", {},
          h("td", { class: "who" }, h("button", { type: "button", onclick: () => clientPanel(c) }, h("b", {}, c.name), h("span", {}, c.occupation))),
          td("הצטרף", "", date(c.joined_on)),
          td("טלפון", "", c.phone ? h("a", { href: "tel:" + c.phone.replace(/[^\d+]/g, ""), dir: "ltr" }, c.phone) : none()),
          td("מייל", "", c.email ? h("a", { href: "mailto:" + c.email, dir: "ltr" }, c.email) : none()),
          td("ח.פ / ת.ז", "date", c.tax_id || none()),
          td("פרויקטים פתוחים", "full", open.length ? h("div", { class: "minis" }, open.map((p) => {
            const e = by(S.staff, p.editor_id);
            return h("button", { type: "button", class: "mini " + (e ? "c" + e.color : ""), onclick: () => projectPanel(p) },
              h("b", {}, stageOf(p)), h("span", {}, [monthName(p.month), editorNames(p).join(" + "), p.deadline && !edited(p) && "דדליין " + fmt(p.deadline)].filter(Boolean).join(" · ")));
          })) : none()),
          td("", "full end", h("button", { type: "button", class: "btn small", onclick: () => projectPanel(null, c.id) }, "פתיחת פרויקט")))];
      }))));
  };
  main.append(h("div", { class: "tools" }, searchBox("חיפוש לפי שם, טלפון, מייל או ח.פ"),
    pick("editor", "כל העורכים", editors().map((e) => [e.id, e.name])),
    pick("stage", "כל השלבים", Object.entries(FILTERS).map(([k, [t]]) => [k, t])),
    tally, h("button", { class: "btn main", onclick: () => clientPanel(null) }, "לקוח חדש")), box);
  S.draw();
}

// חלון צד עם טופס. שואל לפני סגירה אם יש שינויים שלא נשמרו.
function sidePanel(title, body, { save, saveText, extra }) {
  let dirty = false;
  const tryClose = async () => { if (!dirty || await ask("לסגור בלי לשמור?", "השינויים שעשית כאן יימחקו.", "סגירה בלי שמירה", true)) d.close(); };
  const form = h("form", { novalidate: true, oninput: () => { dirty = true; }, onsubmit: submit(async (f) => { await save(f); dirty = false; d.close(); await sync(); }) },
    h("header", {}, h("h2", {}, title), h("button", { type: "button", class: "x", "aria-label": "סגירה", onclick: tryClose }, "×")),
    h("div", { class: "scroll" }, body),
    h("footer", {}, h("p", { class: "err", role: "alert" }),
      h("button", { type: "submit", class: "btn main" }, saveText || "שמירה"),
      h("button", { type: "button", class: "btn", onclick: tryClose }, "ביטול"), h("span", { class: "sp" }), extra));
  const d = dialog("panel", form);
  d.addEventListener("cancel", (e) => { e.preventDefault(); tryClose(); });
  return { close: () => d.close(), touch: () => { dirty = true; }, form };
}
const text = (name, value, props) => h("input", { type: "text", name, value: value ?? "", ...props });
const dateInput = (name, value) => h("input", { type: "date", name, value: value || "" });
const linkField = (name, label, value) => {
  const id = "f-" + name;
  return h("div", { class: "field wide" }, h("label", { for: id }, label),
    h("div", { class: "copy" }, text(name, value, { id, inputmode: "url", dir: "ltr", placeholder: "https://" }), value && link(value, "פתיחה")));
};
function readLink(f, name) {
  try { return cleanUrl(f[name].value); } catch { f[name].focus(); throw show("אחד הקישורים לא תקין. הסמן נמצא עליו."); }
}
const changedOnly = (row, old) => Object.fromEntries(Object.entries(row).filter(([k, v]) => JSON.stringify(v ?? null) !== JSON.stringify(old[k] ?? null)));

function clientPanel(c) {
  const isNew = !c;
  c = c || { name: "", joined_on: today(), phone: "", email: "", tax_id: "", occupation: "", notes: "" };
  const mine = S.projects.filter((p) => p.client_id === c.id).sort((a, b) => (a.month < b.month ? 1 : -1));
  const p = sidePanel(isNew ? "לקוח חדש" : c.name, [
    h("section", { class: "sec" }, h("h3", {}, "פרטי הלקוח"),
      field("שם מלא", text("name", c.name, { maxlength: 200 })),
      field("תאריך הצטרפות", dateInput("joined_on", c.joined_on)),
      field("טלפון", text("phone", c.phone, { dir: "ltr", inputmode: "tel", maxlength: 40 })),
      field("מייל", text("email", c.email, { dir: "ltr", inputmode: "email", maxlength: 200 })),
      field("ח.פ / ת.ז", text("tax_id", c.tax_id, { dir: "ltr", inputmode: "numeric", maxlength: 20 })),
      field("תחום עיסוק", text("occupation", c.occupation, { maxlength: 200 })),
      field("הערות", h("textarea", { name: "notes", rows: 3, maxlength: 5000, value: c.notes }), "wide")),
    !isNew && h("section", { class: "sec" }, h("h3", {}, "פרויקטים"),
      h("div", { class: "wide list" }, mine.length ? mine.map((x) => h("button", { type: "button", class: "item", onclick: () => projectPanel(x) },
        h("span", { class: "id" }, h("b", {}, monthName(x.month)), h("span", {}, `${x.videos_total} סרטונים · ${stageOf(x)}`)),
        h("span", { class: "tag " + (x.paid ? "ok" : "no") }, money(x.price), x.paid ? " שולם" : " לא שולם"))) : h("p", { class: "sub pad" }, "עוד אין פרויקטים ללקוח הזה.")),
      h("button", { type: "button", class: "btn wide", onclick: () => { p.close(); projectPanel(null, c.id); } }, "פתיחת פרויקט ללקוח")),
  ], {
    saveText: isNew ? "הוספת לקוח" : "שמירה",
    save: async (f) => {
      const row = { joined_on: f.joined_on.value || null };
      for (const k of ["name", "phone", "email", "tax_id", "occupation", "notes"]) row[k] = f[k].value.trim();
      if (!row.name) throw show("חסר שם הלקוח.");
      const part = isNew ? row : changedOnly(row, c);
      if (Object.keys(part).length) await saveRow("clients", c.id, part);
      toast("נשמר");
    },
    extra: !isNew && h("button", { type: "button", class: "btn danger", onclick: async () => {
      if (mine.length) return toast("יש ללקוח פרויקטים. צריך קודם למחוק אותם.");
      if (!await ask(`למחוק את ${c.name}?`, "כל פרטי הלקוח יימחקו, ואי אפשר לשחזר אותם.", "מחיקת הלקוח", true)) return;
      try { must(await sb.from("clients").delete().eq("id", c.id)); p.close(); await sync(); toast("הלקוח נמחק"); } catch (e) { toast(say(e)); }
    } }, "מחיקה"),
  });
}

/* ---------- פרויקטים ---------- */

function projectsPage(main) {
  const box = h("div"), bar = h("div", { class: "chipsbar", role: "group", "aria-label": "סינון לפי שלב" });
  const pick = (k, label, opts) => select(label, S.f[k], [["", label], ...opts], (v) => { S.f[k] = v; S.draw(); });
  const clear = h("button", { type: "button", class: "btn", onclick: () => { S.f = noFilter(); S.q = ""; render(); } }, "ניקוי סינון");
  S.draw = () => {
    const f = S.f;
    clear.hidden = !S.q && !Object.values(f).some(Boolean);
    const base = S.projects.filter((p) => {
      const c = clientOf(p);
      return matches(S.q, c.name, c.occupation, c.phone) && (!f.editor || hasEditor(p, f.editor)) && (!f.photographer || p.photographer_id === f.photographer)
        && (!f.supplier || p.supplier_id === f.supplier) && (!f.style || n(p, f.style) > 0)
        && (S.allMonths || p.month === S.month || (p.month < S.month && !closed(p)));
    });
    bar.replaceChildren(h("button", { type: "button", "aria-pressed": String(!f.stage), onclick: () => { f.stage = ""; S.draw(); } }, "הכול ", h("b", {}, base.length)),
      ...Object.entries(FILTERS).map(([k, [t, ok]]) => {
        const c = base.filter(ok).length;
        return h("button", { type: "button", class: (c ? "" : "zero") + (k === "late" && c ? " alert" : ""), "aria-pressed": String(f.stage === k), onclick: () => { f.stage = f.stage === k ? "" : k; S.draw(); } }, t + " ", h("b", {}, c));
      }));
    const list = base.filter((p) => !f.stage || FILTERS[f.stage][1](p));
    const order = (a, b) => ((a.deadline || "9") < (b.deadline || "9") ? -1 : (a.deadline || "9") > (b.deadline || "9") ? 1 : he(clientOf(a).name, clientOf(b).name));
    const parts = S.allMonths
      ? [...Map.groupBy(list, (p) => p.month)].sort((a, b) => (a[0] < b[0] ? 1 : -1)).map(([m, l]) => [monthName(m), l])
      : [[monthName(S.month), list.filter((p) => p.month === S.month)], ["פתוחים מחודשים קודמים", list.filter((p) => p.month !== S.month)]];
    const full = parts.filter(([, l]) => l.length);
    if (!full.length) return box.replaceChildren(empty(base.length || S.q || Object.values(f).some(Boolean) ? "אין פרויקטים שמתאימים לסינון." : "אין פרויקטים פתוחים בחודש הזה.",
      h("button", { class: "btn main", onclick: () => projectPanel(null) }, "פרויקט חדש")));
    box.replaceChildren(...full.map(([t, l]) => h("section", { class: "part" },
      h("h2", {}, t, h("small", {}, l.length === 1 ? "פרויקט אחד" : `${l.length} פרויקטים`)),
      S.suppliers.map((s) => [s, l.filter((p) => oneInvoice(p) === s.id)]).filter(([, x]) => x.length).map(([s, x]) =>
        fold("projects" + s.id + t, s.name, count(x.length, "פרויקט אחד", "פרויקטים"), [h("b", {}, money(gross(x))), h("small", {}, `${money(net(x))} לפני מע״מ`)], projectTable(x.sort(order)), !!(S.q || Object.values(f).some(Boolean)))),
      l.some((p) => !oneInvoice(p)) && projectTable(l.filter((p) => !oneInvoice(p)).sort(order)))));
  };
  main.append(h("div", { class: "tools" }, monthNav(true), searchBox("חיפוש לקוח"), h("button", { class: "btn main", onclick: () => projectPanel(null) }, "פרויקט חדש")),
    h("div", { class: "tools tight" },
      pick("editor", "כל העורכים", editors().map((e) => [e.id, e.name])),
      pick("photographer", "כל הצלמים", photographers().map((e) => [e.id, e.name])),
      pick("supplier", "כל הספקים", S.suppliers.map((e) => [e.id, e.name])),
      pick("style", "כל הסוגים", Object.entries(STYLES)), clear), bar, box);
  S.draw();
}

const editorOptions = (p) => editors().filter((e) => e.active || e.id === p.editor_id)
  .map((e) => { const off = !e.advanced && rest(p).n_advanced + rest(p).n_premium > 0, dup = (p.split || []).some((x) => x.editor_id === e.id); return [e.id, e.name + (dup ? " (עורך נוסף כאן)" : off ? " (לא עושה אדוונס ופרימיום)" : ""), (off || dup) && e.id !== p.editor_id]; });

function projectTable(list) {
  return h("div", { class: "sheet" }, h("table", { class: "projects" },
    h("thead", {},
      h("tr", { class: "groups" }, h("th", { class: "who" }, ""), h("th", { class: "g" }, ""), h("th", { class: "g", colspan: 2 }, "קריאייטיב"), h("th", { class: "g" }, "סרטונים"),
        h("th", { class: "g" }, "צילום"), h("th", { class: "g", colspan: 4 }, "עריכה"), h("th", { class: "g", colspan: 3 }, "תשלום")),
      h("tr", {}, h("th", { class: "who" }, "לקוח"), h("th", { class: "g" }, "שלב"), h("th", { class: "g" }, "פגישה"), h("th", {}, "תסריטים"), h("th", { class: "g" }, "כמות וסוגים"),
        h("th", { class: "g" }, "תאריך וצלם"), h("th", { class: "g" }, "עורך"), h("th", {}, "דדליין"), h("th", {}, "חומרים"), h("th", {}, "ערוך"),
        h("th", { class: "g" }, "לפני מע״מ"), h("th", {}, "מצב"), h("th", {}, "חשבונית"))),
    h("tbody", {}, list.map((p) => {
      const c = clientOf(p), e = by(S.staff, p.editor_id);
      const tone = e ? "c" + e.color : "";
      return h("tr", { class: tone },
        h("td", { class: "who stripe" }, h("button", { type: "button", onclick: () => projectPanel(p) }, h("b", {}, c.name),
          h("span", {}, [c.occupation, supplierOf(p.supplier_id)].filter(Boolean).join(" · ")))),
        td("שלב", "g full", track(p)),
        td("פגישת קריאייטיב", "g", p.no_creative ? none("בלי קריאייטיב") : date(p.creative_on)),
        td("תסריטים", "", linkOr(p.creative_url, "קישור")),
        td("סרטונים", "g full", h("button", { type: "button", class: "styles", title: "סוגי הסרטונים", onclick: async () => {
          const got = await stylesDialog(p.videos_total, p);
          if (got) patch(p.id, got, "סוגי הסרטונים עודכנו");
        } }, h("b", {}, p.videos_total), chips(p))),
        td("יום צילום וצלם", "g", date(p.shoot_on), h("small", {}, [nameOf(p.photographer_id) || "בלי צלם", p.shoot_days > 1 && `${p.shoot_days} ימים`].filter(Boolean).join(" · "))),
        td("עורך", "g tint", select("עורך של " + c.name, p.editor_id, [["", "לבחור"], ...editorOptions(p)], (v) => patch(p.id, { editor_id: v || null }, v ? `${c.name} עבר אל ${nameOf(v)}` : "השיבוץ בוטל"), "who-edits"),
          p.editor_id && h("button", { type: "button", class: "splitbtn", title: "חלוקת הסרטונים בין כמה עורכים", onclick: async () => {
            const got = await splitDialog(p);
            if (got) patch(p.id, got, got.split.length ? "החלוקה נשמרה" : "כל הסרטונים אצל עורך אחד");
          } }, p.split.length ? p.split.map((x) => h("span", { class: "chip c" + (by(S.staff, x.editor_id)?.color ?? 0) }, `+ ${nameOf(x.editor_id)}: ${total4(x)}`)) : "+ עורך נוסף")),
        td("דדליין", "", deadlineCell(p)),
        td("חומרים", "", p.raw_url || p.raw_url_2 ? h("div", { class: "links" }, p.raw_url && link(p.raw_url, "גולמי"), p.raw_url_2 && link(p.raw_url_2, "נוסף")) : none()),
        td("ערוך", edited(p) ? "good" : "", folders(p).some((x) => x.url) ? h("div", { class: "links" }, folderLinks(p, "תיקייה")) : none()),
        td("לפני מע״מ", "g date", p.price ? money(p.price) : none("לא חושב")),
        td("מצב תשלום", p.paid ? "good" : "bad", h("button", { type: "button", class: "st " + (p.paid ? "ok" : "no"), onclick: () => togglePaid(p) }, p.paid ? "שולם" : "לא שולם"),
          p.paid && h("small", {}, fmt(p.paid_on))),
        td("חשבונית", "", linkOr(p.invoice_url, "חשבונית")));
    }))));
}
async function togglePaid(p) {
  if (p.paid && !await ask("לבטל את סימון התשלום?", `${clientOf(p).name} יחזור לרשימת החייבים.`, "ביטול הסימון")) return;
  patch(p.id, { paid: !p.paid }, p.paid ? "הסימון בוטל" : "סומן כשולם, עם התאריך של היום");
}

// החלונית הקטנה של סוגי הסרטונים. אי אפשר לעבור את הכמות הכוללת.
function stylesDialog(total, p) {
  return new Promise((done) => {
    const v = Object.fromEntries(STYLE_KEYS.map((s) => [s, n(p, s)]));
    let out = null;
    const left = h("p", { class: "left", "aria-live": "polite" });
    const rows = {};
    const used = () => STYLE_KEYS.reduce((t, s) => t + v[s], 0);
    const set = (s, x) => { v[s] = Math.max(0, Math.min(Math.trunc(x) || 0, total - (used() - v[s]))); draw(); };
    const draw = () => {
      const rest = total - used();
      left.textContent = rest > 0 ? `נשאר לחלק ${rest} מתוך ${total}` : rest === 0 ? `כל ${total} הסרטונים חולקו` : `יש ${-rest} יותר מדי. הכמות הכוללת היא ${total}.`;
      left.className = "left " + (rest === 0 ? "ok" : rest < 0 ? "over" : "");
      for (const s of STYLE_KEYS) { rows[s].inp.value = v[s]; rows[s].plus.disabled = rest <= 0; rows[s].minus.disabled = !v[s]; }
      okBtn.disabled = rest < 0;
    };
    const okBtn = h("button", { type: "submit", class: "btn main" }, "אישור");
    const d = dialog("pop small", h("form", { onsubmit: (e) => { e.preventDefault(); e.stopPropagation(); out = Object.fromEntries(STYLE_KEYS.map((s) => ["n_" + s, v[s]])); d.close(); } },
      h("h2", {}, "סוגי הסרטונים"), left,
      h("div", { class: "steps" }, STYLE_KEYS.map((s) => {
        const inp = h("input", { type: "number", min: 0, max: total, inputmode: "numeric", "aria-label": STYLES[s], onchange: () => set(s, Number(inp.value)), onfocus: () => inp.select() });
        const plus = h("button", { type: "button", class: "btn", "aria-label": "עוד " + STYLES[s], onclick: () => set(s, v[s] + 1) }, "+");
        const minus = h("button", { type: "button", class: "btn", "aria-label": "פחות " + STYLES[s], onclick: () => set(s, v[s] - 1) }, "−");
        rows[s] = { inp, plus, minus };
        return h("div", { class: "step" }, h("span", { class: "chip s-" + s }, STYLES[s]),
          h("button", { type: "button", class: "btn small ghost", onclick: () => set(s, total) }, "כל השאר"), minus, inp, plus);
      })),
      h("div", { class: "row" }, okBtn, h("button", { type: "button", class: "btn", onclick: () => d.close() }, "ביטול"))));
    d.addEventListener("close", () => done(out));
    draw();
  });
}

const styleCount = (x) => count(total4(x), "סרטון אחד", "סרטונים");
// חלוקת הסרטונים בין עורכים. מחזיר split ו-editor_which, או כלום אם בוטל.
async function splitDialog(p) {
  if (!classified(p)) {
    toast("קודם בוחרים את סוגי הסרטונים, כי לפיהם מחושב התשלום לכל עורך.");
    const got = await stylesDialog(p.videos_total, p);
    if (!got || !STYLE_KEYS.some((s) => got["n_" + s])) return null;
    const next = await splitDialog({ ...p, ...got });
    return next && { ...got, ...next };
  }
  return new Promise((done) => {
    const blank = () => ({ editor_id: "", n_basic: 0, n_classic: 0, n_advanced: 0, n_premium: 0, which: "", pay: null, pay_manual: false, paid_on: null });
    const l = p.split.length ? structuredClone(p.split) : [blank()];
    const used = STYLE_KEYS.filter((s) => n(p, s) > 0);
    let out = null;
    const list = h("div", { class: "shares" }), left = h("div", { class: "chipline", "aria-live": "polite" }), err = h("p", { class: "err", role: "alert" });
    const main = nameOf(p.editor_id) || "העורך הראשי";
    const which = text("", p.editor_which, { maxlength: 500, "aria-label": "אילו סרטונים אצל " + main, placeholder: "אילו סרטונים? למשל: 1 עד 7" });
    let refreshers = [];
    const draw = () => { err.textContent = ""; const m = rest({ ...p, split: l }); left.replaceChildren(h("b", {}, count(m.videos_total, "סרטון אחד", "סרטונים")), ...chips(m).flat().filter(Boolean)); refreshers.forEach((f) => f()); };
    const build = () => {
      refreshers = [];
      list.replaceChildren(...l.map((x, i) => {
        const who = h("span"), pay = h("small", {});
        const drawWho = () => who.replaceChildren(select("עורך נוסף", x.editor_id, [["", "לבחור עורך"], ...editors().filter((e) => (e.active || e.id === x.editor_id) && e.id !== p.editor_id)
          .map((e) => { const no = !e.advanced && x.n_advanced + x.n_premium > 0, dup = l.some((y) => y !== x && y.editor_id === e.id); return [e.id, e.name + (no ? " (לא עושה אדוונס ופרימיום)" : dup ? " (כבר בחלוקה)" : ""), (no || dup) && e.id !== x.editor_id]; })],
          (v) => { Object.assign(x, { editor_id: v, paid_on: null, pay: null, pay_manual: false }); draw(); }));
        const rows = used.map((s) => {
          const free = () => n(p, s) - sum(l, (y) => (y === x ? 0 : n(y, s)));
          const set = (v) => { x["n_" + s] = Math.max(0, Math.min(Math.trunc(v) || 0, free())); draw(); };
          const inp = h("input", { type: "number", min: 0, inputmode: "numeric", "aria-label": `${STYLES[s]} לעורך נוסף ${i + 1}`, onchange: () => set(Number(inp.value)), onfocus: () => inp.select() });
          const plus = h("button", { type: "button", class: "btn", "aria-label": "עוד " + STYLES[s], onclick: () => set(n(x, s) + 1) }, "+");
          const minus = h("button", { type: "button", class: "btn", "aria-label": "פחות " + STYLES[s], onclick: () => set(n(x, s) - 1) }, "−");
          refreshers.push(() => { inp.value = n(x, s); plus.disabled = n(x, s) >= free(); minus.disabled = !n(x, s); });
          return h("div", { class: "step" }, h("span", { class: "chip s-" + s }, STYLES[s]), minus, inp, plus, h("small", {}, `מתוך ${n(p, s)}`));
        });
        refreshers.push(() => { drawWho(); pay.textContent = total4(x) ? `${styleCount(x)}, תשלום ${money(splitPay(x))}` : ""; });
        const note = text("", x.which, { maxlength: 500, "aria-label": `אילו סרטונים לעורך נוסף ${i + 1}`, placeholder: "אילו סרטונים? למשל: 8, 9 ו-10", oninput: () => { x.which = note.value; } });
        return h("section", { class: "share" }, h("div", { class: "sharehead" }, who, h("button", { type: "button", class: "btn small danger", onclick: () => { l.splice(i, 1); build(); } }, "הסרה")),
          h("div", { class: "steps" }, rows), note, pay);
      }));
      draw();
    };
    const d = dialog("pop", h("form", { novalidate: true, onsubmit: (e) => {
      e.preventDefault(); e.stopPropagation();
      const bad = l.some((x) => !x.editor_id) ? "צריך לבחור עורך, או להסיר את השורה." : l.some((x) => !total4(x)) ? "צריך לבחור כמה סרטונים מקבל כל עורך נוסף."
        : rest({ ...p, split: l }).videos_total < 1 ? ERR.split_all
        : l.some((x) => x.editor_id === p.editor_id) ? ERR.split_same
        : l.some((x) => x.n_advanced + x.n_premium > 0 && !by(S.staff, x.editor_id)?.advanced) ? ERR.editor_not_advanced : "";
      if (bad) { err.textContent = bad; return; }
      out = { split: l.map((x) => ({ ...x, which: x.which.trim(), pay: splitPay(x) })), editor_which: l.length ? which.value.trim() : "" };
      d.close();
    } },
      h("h2", {}, "חלוקה בין עורכים"), h("p", { class: "sub" }, "מה שעובר לעורך נוסף יורד אוטומטית מהעורך הראשי, גם בתשלום."),
      list, h("button", { type: "button", class: "btn small", onclick: () => { l.push(blank()); build(); } }, "הוספת עוד עורך"),
      h("section", { class: "share main" }, h("b", {}, `נשאר אצל ${main}`), left, which), err,
      h("div", { class: "row" }, h("button", { type: "submit", class: "btn main" }, "אישור"), h("button", { type: "button", class: "btn", onclick: () => d.close() }, "ביטול"))));
    d.addEventListener("close", () => done(out));
    build();
  });
}

function projectPanel(p, clientId) {
  const isNew = !p;
  const first = S.suppliers[0];
  p = p || {
    client_id: clientId || "", month: S.allMonths ? thisMonth() : S.month, supplier_id: first?.id || null, no_creative: false, videos_total: first?.default_videos || 5,
    n_basic: 0, n_classic: 0, n_advanced: 0, n_premium: 0, shoot_days: 1, shoot_location: "", videos: [], price: 0, vat: S.settings[0]?.vat ?? 18,
    price_manual: false, editor_pay_manual: false, photographer_pay_manual: false, paid: false, notes: "", links: [], editor_notes: "",
    split: [], split_work: {}, editor_which: "",
  };
  const cur = { ...p, split: structuredClone(p.split) };
  const c = by(S.clients, p.client_id);
  let touchedTotal = !isNew, autoDeadline = !p.deadline || (p.shoot_on && p.deadline === plusDays(p.shoot_on, 7));

  const occupation = text("occupation", c?.occupation, { maxlength: 200 });
  const client = select("לקוח", p.client_id, [["", "לבחור לקוח"], ...[...S.clients].sort((a, b) => he(a.name, b.name)).map((x) => [x.id, x.name])],
    (v) => { occupation.value = by(S.clients, v)?.occupation || ""; });
  const total = h("input", { type: "number", min: 1, max: 200, inputmode: "numeric", value: p.videos_total, oninput: () => { touchedTotal = true; cur.videos_total = Math.trunc(Number(total.value)) || 0; draw(); } });
  const supplier = select("ספק", p.supplier_id, [["", "לא נבחר"], ...S.suppliers.map((s) => [s.id, s.name])], (v) => {
    cur.supplier_id = v || null;
    const s = by(S.suppliers, v);
    if (s && !touchedTotal) { cur.videos_total = s.default_videos; total.value = s.default_videos; }
    draw();
  });
  const styleBox = h("span", { class: "chipline" }), hint = h("p", { class: "wide sub warn" });
  const styleBtn = h("button", { type: "button", class: "btn", onclick: async () => {
    if (cur.videos_total < 1) return toast("צריך קודם למלא כמות סרטונים.");
    const got = await stylesDialog(cur.videos_total, cur);
    if (got) { Object.assign(cur, got); ui.touch(); draw(); }
  } }, "סוגי הסרטונים");
  const editorBox = h("span");
  const amount = (key, label, calc) => {
    const manual = key + "_manual";
    const inp = h("input", { type: "number", min: 0, step: "0.01", inputmode: "decimal", "aria-label": label, value: p[manual] ? p[key] ?? "" : "", oninput: () => { cur[key] = inp.value === "" ? null : Number(inp.value); draw(); } });
    const cb = h("input", { type: "checkbox", checked: p[manual], onchange: () => {
      cur[manual] = cb.checked;
      if (cb.checked) { inp.value = cur[key] ?? ""; }
      draw();
    } });
    const auto = h("b", { class: "sumline" });
    const el = h("div", { class: "field" }, h("span", {}, label), auto, inp, h("label", { class: "check" }, cb, "סכום ידני"));
    return { el, draw() {
      const same = !isNew && STYLE_KEYS.every((s) => n(cur, s) === n(p, s)) && cur.videos_total === p.videos_total && (key !== "price" || cur.supplier_id === p.supplier_id) && (key !== "editor_pay" || STYLE_KEYS.every((s) => n(rest(cur), s) === n(rest(p), s))) && !p[manual];
      if (!cur[manual]) cur[key] = same ? p[key] : calc(cur);
      inp.hidden = !cur[manual]; auto.hidden = cur[manual];
      auto.textContent = cur[key] == null ? "אין תעריף, צריך סכום ידני" : money(cur[key]);
    } };
  };
  const price = amount("price", "כמה הלקוח צריך לשלם, לפני מע״מ", listPrice);
  const ePay = amount("editor_pay", p.split.length ? "תשלום לעורך הראשי" : "תשלום לעורך", (x) => listEditor(rest(x)));
  const pPay = amount("photographer_pay", "תשלום לצלם", listPhotographer);
  const gross = h("p", { class: "wide sub" });
  const splitLine = h("div", { class: "chipline" }), splitBtn = h("button", { type: "button", class: "btn", onclick: async () => {
    const got = await splitDialog({ ...cur, editor_id: editorBox.firstChild.value || null });
    if (got) { Object.assign(cur, got); ui.touch(); draw(); drawPays(); }
  } });
  // תשלום לכל עורך נוסף: אוטומטי, אלא אם נכתב סכום אחר
  const sharePays = h("div", { class: "wide shares" });
  const drawPays = () => sharePays.replaceChildren(...cur.split.map((x) => {
    const name = nameOf(x.editor_id);
    const inp = h("input", { type: "number", min: 0, step: "0.01", inputmode: "decimal", "aria-label": "סכום ידני ל" + name, value: x.pay_manual ? x.pay : "", placeholder: String(x.pay_manual ? listEditor(x) : x.pay ?? listEditor(x)),
      oninput: () => { x.pay_manual = inp.value !== ""; x.pay = x.pay_manual ? Number(inp.value) : listEditor(x); } });
    const on = h("input", { type: "date", "aria-label": `שולם ל${name} בתאריך`, value: x.paid_on || "", oninput: () => { x.paid_on = on.value || null; } });
    return h("section", { class: "share pays" }, field(`תשלום ל${name}, ריק = אוטומטי`, inp), field(`שולם ל${name} בתאריך`, on));
  }));
  const draw = () => {
    const mainRest = rest(cur);
    splitBtn.textContent = cur.split.length ? "עריכת החלוקה" : "הוספת עורך נוסף";
    splitLine.replaceChildren(...cur.split.length ? [h("span", { class: "chip" }, `${nameOf(editorBox.firstChild?.value ?? p.editor_id) || "עורך ראשי"}: ${mainRest.videos_total}`),
      ...cur.split.map((x) => h("span", { class: "chip c" + (by(S.staff, x.editor_id)?.color ?? 0) }, `${nameOf(x.editor_id)}: ${total4(x)} (${stylesText(x)})${x.which ? ", " + x.which : ""}`))] : [h("span", { class: "sub" }, "כל הסרטונים אצל עורך אחד")]);
    const over = classified(cur) - cur.videos_total;
    styleBox.replaceChildren(...chips(cur).flat().filter(Boolean));
    const s = by(S.suppliers, cur.supplier_id);
    hint.textContent = over > 0 ? `סומנו ${classified(cur)} סרטונים, אבל הכמות היא ${cur.videos_total}. צריך לעדכן את הסוגים.`
      : cur.split.length && (mainRest.videos_total < 1 || STYLE_KEYS.some((k) => n(mainRest, k) < 0)) ? "החלוקה בין העורכים כבר לא מתאימה לכמויות. צריך לעדכן אותה בחלק של העריכה."
      : s?.only_tens && cur.videos_total % 10 ? `אצל ${s.name} יש רק חבילות של 10.` : "";
    hint.hidden = !hint.textContent;
    const was = editorBox.firstChild?.value ?? p.editor_id ?? "";
    editorBox.replaceChildren(select("עורך", was, [["", "עוד לא נבחר"], ...editorOptions({ ...cur, editor_id: was })], () => draw()));
    [price, ePay, pPay].forEach((x) => x.draw());
    gross.textContent = `כולל מע״מ ${Number(cur.vat)}%: ${money(round((cur.price || 0) * (1 + cur.vat / 100)))}`;
  };
  const deadline = dateInput("deadline", p.deadline);
  deadline.addEventListener("input", () => { autoDeadline = false; });
  const shoot = dateInput("shoot_on", p.shoot_on);
  shoot.addEventListener("input", () => { if (autoDeadline || !deadline.value) { autoDeadline = true; deadline.value = shoot.value ? plusDays(shoot.value, 7) : ""; } });
  const photographer = select("צלם", p.photographer_id, [["", "עוד לא נבחר"], ...photographers().filter((x) => x.active || x.id === p.photographer_id).map((x) => [x.id, x.name])], () => {});
  const box = (name, checked, label) => h("label", { class: "check wide" }, h("input", { type: "checkbox", name, checked }), label);
  const month = h("input", { type: "month", name: "month", value: p.month.slice(0, 7), required: true });

  const ui = sidePanel(isNew ? "פרויקט חדש" : c.name, [
    !isNew && h("div", { class: "wide" }, track(p)),
    h("section", { class: "sec" }, h("h3", {}, "לקוח"),
      isNew ? field("שם מלא", client) : h("div", { class: "field" }, h("span", {}, "לקוח"), h("button", { type: "button", class: "btn", onclick: () => clientPanel(c) }, "פרטי הלקוח")),
      field("תחום עיסוק", occupation), field("ספק", supplier), field("חודש", month)),
    h("section", { class: "sec" }, h("h3", {}, "קריאייטיב"),
      field("תאריך פגישת קריאייטיב", dateInput("creative_on", p.creative_on)), box("no_creative", p.no_creative, "אין פגישת קריאייטיב בפרויקט הזה"),
      linkField("creative_url", "קישור לקריאייטיב (תסריטים)", p.creative_url), linkField("examples_url", "קישור לסרטונים לדוגמה", p.examples_url)),
    h("section", { class: "sec" }, h("h3", {}, "סרטונים"),
      field("כמות סרטונים", total), h("div", { class: "field" }, h("span", {}, "חלוקה"), styleBtn), h("div", { class: "wide" }, styleBox), hint),
    h("section", { class: "sec" }, h("h3", {}, "צילום"),
      field("תאריך צילומים", shoot), field("ימי צילום", h("input", { type: "number", name: "shoot_days", min: 1, max: 60, value: p.shoot_days })),
      field("צלם", photographer), field("מיקום", text("shoot_location", p.shoot_location, { maxlength: 300 })),
      linkField("raw_url", "קישור לחומר הגולמי", p.raw_url), linkField("raw_url_2", "חומר גולמי נוסף", p.raw_url_2)),
    h("section", { class: "sec" }, h("h3", {}, "עריכה"),
      field("עורך", editorBox), field("דדליין (שבוע מיום הצילום)", deadline),
      h("div", { class: "field wide" }, h("span", {}, "חלוקה בין עורכים"), splitLine, h("div", {}, splitBtn)),
      linkField("edited_url", "קישור לתיקייה הערוכה", p.edited_url), box("edited", !!p.edited_at, p.split.length ? `העריכה של ${nameOf(p.editor_id) || "העורך הראשי"} הסתיימה` : "העריכה הסתיימה"),
      p.split.map((x) => { const w = shareWork(p, x), name = nameOf(x.editor_id); return h("section", { class: "wide share" }, h("b", {}, "החלק של " + name),
        w.notes && h("p", { class: "pre" }, w.notes),
        h("div", { class: "links" }, w.videos.filter((v) => v.url).map((v, i) => link(v.url, v.title || `סרטון ${i + 1}`)), w.links.map((v, i) => link(v.url, v.title || `קישור ${i + 1}`))),
        linkField("su_" + x.editor_id, "קישור לתיקייה הערוכה, " + name, w.edited_url), box("se_" + x.editor_id, !!w.edited_at, `העריכה של ${name} הסתיימה`)); }),
      videoList(p.videos), linkList(p.links), notesField(p.editor_notes, "הערות משותפות עם העורך")),
    h("section", { class: "sec" }, h("h3", {}, "תשלום של הלקוח"), price.el,
      h("div", { class: "field" }, h("span", {}, "שולם?"), h("label", { class: "check" }, h("input", { type: "checkbox", name: "paid", checked: p.paid }), "שולם")),
      gross, field("תאריך תשלום", dateInput("paid_on", p.paid_on)),
      linkField("payment_url", "קישור לתשלום", p.payment_url), linkField("invoice_url", "קישור לחשבונית מס", p.invoice_url)),
    h("section", { class: "sec" }, h("h3", {}, "תשלום לצוות"), ePay.el, pPay.el, sharePays,
      field("שולם לעורך בתאריך", dateInput("editor_paid_on", p.editor_paid_on)), field("שולם לצלם בתאריך", dateInput("photographer_paid_on", p.photographer_paid_on))),
    h("section", { class: "sec" }, h("h3", {}, "הערות פרטיות, רק אתה רואה"), h("textarea", { class: "wide", name: "notes", rows: 3, maxlength: 5000, "aria-label": "הערות", value: p.notes })),
  ], {
    saveText: isNew ? "פתיחת הפרויקט" : "שמירה",
    save: async (f) => {
      const row = { supplier_id: cur.supplier_id, videos_total: cur.videos_total, shoot_location: f.shoot_location.value.trim(), notes: f.notes.value.trim() };
      const cid = isNew ? client.value : p.client_id;
      if (!cid) throw show("צריך לבחור לקוח.");
      if (!/^\d{4}-\d{2}$/.test(month.value)) throw show("צריך לבחור חודש, בצורה 2027-01.");
      if (!(row.videos_total >= 1 && row.videos_total <= 200)) throw show("כמות הסרטונים צריכה להיות בין 1 ל-200.");
      if (classified(cur) > row.videos_total) throw show("סומנו יותר סוגי סרטונים מהכמות הכוללת.");
      row.month = month.value + "-01";
      for (const s of STYLE_KEYS) row["n_" + s] = n(cur, s);
      for (const k of ["creative_on", "shoot_on", "deadline", "paid_on", "editor_paid_on", "photographer_paid_on"]) row[k] = f[k].value || null;
      for (const k of ["creative_url", "examples_url", "raw_url", "raw_url_2", "edited_url", "payment_url", "invoice_url"]) row[k] = readLink(f, k);
      row.no_creative = f.no_creative.checked;
      row.paid = f.paid.checked;
      if (row.paid_on && !row.paid) throw show("מולא תאריך תשלום, אבל לא סומן ״שולם״.");
      row.shoot_days = Math.trunc(Number(f.shoot_days.value)) || 1;
      if (row.shoot_days < 1 || row.shoot_days > 60) throw show("מספר ימי הצילום לא תקין.");
      row.editor_id = editorBox.firstChild.value || null;
      const left = rest(cur);
      if (cur.split.length && (left.videos_total < 1 || STYLE_KEYS.some((k) => n(left, k) < 0))) throw show("החלוקה בין העורכים לא מתאימה לכמויות. צריך לעדכן אותה.");
      if (cur.split.some((x) => x.editor_id === row.editor_id)) throw show(ERR.split_same);
      if (cur.split.some((x) => x.pay_manual && !(x.pay >= 0))) throw show("אחד הסכומים לעורכים לא תקין.");
      row.split = cur.split;
      row.editor_which = cur.editor_which;
      // רק מה ששונה כאן נשמר, מעל הנתונים העדכניים של העורך
      const works = {};
      for (const x of p.split.filter((y) => cur.split.some((z) => z.editor_id === y.editor_id))) {
        const w = shareWork(p, x), url = readLink(f, "su_" + x.editor_id), fin = f["se_" + x.editor_id].checked, d = {};
        if (url !== w.edited_url) d.edited_url = url;
        if (fin !== !!w.edited_at) d.edited_at = fin ? new Date().toISOString() : null;
        if (Object.keys(d).length) works[x.editor_id] = d;
      }
      row.photographer_id = photographer.value || null;
      row.edited_at = f.edited.checked ? p.edited_at || new Date().toISOString() : null;
      row.videos = readVideos(f, row.videos_total);
      row.links = readLinks(f);
      row.editor_notes = f.editor_notes.value.trim();
      for (const k of ["price", "editor_pay", "photographer_pay"]) {
        row[k + "_manual"] = cur[k + "_manual"];
        if (cur[k + "_manual"]) {
          if (cur[k] == null || !(cur[k] >= 0)) throw show("סומן סכום ידני, אבל הסכום ריק.");
          row[k] = cur[k];
        }
      }
      const part = isNew ? { ...row, client_id: cid } : changedOnly(row, p);
      if (Object.keys(works).length) {
        const now = must(await sb.from("projects").select("split_work").eq("id", p.id).single()).split_work;
        part.split_work = { ...now, ...Object.fromEntries(Object.entries(works).map(([id, d]) => [id, { ...now[id], ...d }])) };
      }
      const occ = occupation.value.trim();
      if (Object.keys(part).length) await saveRow("projects", p.id, part);
      if (occ !== (by(S.clients, cid)?.occupation || "")) await saveRow("clients", cid, { occupation: occ });
      toast(isNew ? "הפרויקט נפתח" : "נשמר");
    },
    extra: !isNew && [h("button", { type: "button", class: "btn", onclick: () => historyDialog(p) }, "תיעוד"),
      h("button", { type: "button", class: "btn danger", onclick: async () => {
        if (!await ask("למחוק את הפרויקט?", `הפרויקט של ${c.name} מ${monthName(p.month)} יימחק גם אצל העורך והצלם, ואי אפשר לשחזר אותו.`, "מחיקת הפרויקט", true)) return;
        try { must(await sb.from("projects").delete().eq("id", p.id)); ui.close(); await sync(); toast("הפרויקט נמחק"); } catch (e) { toast(say(e)); }
      } }, "מחיקה")],
  });
  draw();
  drawPays();
}

// רשימת הסרטונים הערוכים: שם, סוג וקישור לכל סרטון
function videoList(videos) {
  const box = h("div", { class: "vids" });
  const add = (v) => box.append(h("div", { class: "vid" },
    text("", v.title, { class: "v-title", placeholder: "שם הסרטון", "aria-label": "שם הסרטון", maxlength: 200 }),
    select("סוג", v.style, [["", "סוג"], ...Object.entries(STYLES)], () => {}, "v-style"),
    text("", v.url, { class: "v-url", dir: "ltr", inputmode: "url", placeholder: "https://", "aria-label": "קישור לסרטון" }),
    h("button", { type: "button", class: "btn small danger", "aria-label": "הסרת הסרטון", onclick: (e) => {
      const form = box.closest("form");
      e.currentTarget.closest(".vid").remove();
      form.dispatchEvent(new Event("input"));
    } }, "×")));
  videos.forEach(add);
  return h("div", { class: "field wide" }, h("span", {}, "קישורים לסרטונים, אחד אחד (לא חובה)"), box,
    h("button", { type: "button", class: "btn small", onclick: () => { add({}); box.lastChild.querySelector("input").focus(); } }, "הוספת סרטון"));
}
const notesField = (value, label) => field(label, h("textarea", { name: "editor_notes", rows: 4, maxlength: 5000, value }), "wide");
// קישורים חופשיים, עם שם לכל קישור
function linkList(links) {
  const box = h("div", { class: "vids" });
  const add = (v) => box.append(h("div", { class: "vid two" },
    text("", v.title, { class: "l-title", placeholder: "שם הקישור", "aria-label": "שם הקישור", maxlength: 200 }),
    text("", v.url, { class: "l-url", dir: "ltr", inputmode: "url", placeholder: "https://", "aria-label": "כתובת הקישור" }),
    h("button", { type: "button", class: "btn small danger", "aria-label": "הסרת הקישור", onclick: (e) => {
      const form = box.closest("form");
      e.currentTarget.closest(".vid").remove();
      form.dispatchEvent(new Event("input"));
    } }, "×")));
  links.forEach(add);
  return h("div", { class: "field wide" }, h("span", {}, "קישורים נוספים"), box,
    h("button", { type: "button", class: "btn small", onclick: () => { add({}); box.lastChild.querySelector("input").focus(); } }, "הוספת קישור"));
}
function readLinks(f) {
  const out = [];
  for (const r of f.querySelectorAll(".vid.two")) {
    const title = r.querySelector(".l-title").value.trim(), u = r.querySelector(".l-url");
    if (!title && !u.value.trim()) continue;
    let url = null;
    try { url = cleanUrl(u.value); } catch { /* מטופל בשורה הבאה */ }
    if (!url) { u.focus(); throw show("אחד הקישורים הנוספים ריק או לא תקין."); }
    out.push({ title, url });
  }
  if (out.length > 50) throw show("אפשר להוסיף עד 50 קישורים.");
  return out;
}
const sameList = (a, b, keys) => JSON.stringify(a.map((x) => keys.map((k) => x[k] ?? null))) === JSON.stringify(b.map((x) => keys.map((k) => x[k] ?? null)));
function readVideos(f, max) {
  const out = [];
  for (const r of f.querySelectorAll(".vid:not(.two)")) {
    const title = r.querySelector(".v-title").value.trim(), style = r.querySelector(".v-style").value, u = r.querySelector(".v-url");
    if (!title && !u.value.trim()) continue;
    let url;
    try { url = cleanUrl(u.value); } catch { u.focus(); throw show("הקישור לאחד הסרטונים לא תקין."); }
    out.push({ title, style, url });
  }
  if (out.length > max) throw show(`יש ${out.length} סרטונים ברשימה, אבל הכמות בפרויקט היא ${max}.`);
  return out;
}

const FIELD_NAMES = {
  created: "הפרויקט נפתח", month: "חודש", supplier_id: "ספק", no_creative: "בלי קריאייטיב", creative_on: "פגישת קריאייטיב", creative_url: "קישור קריאייטיב",
  examples_url: "סרטונים לדוגמה", videos_total: "כמות סרטונים", n_basic: "בייסיק", n_classic: "קלאסיק", n_advanced: "אדוונס", n_premium: "פרימיום",
  photographer_id: "צלם", shoot_days: "ימי צילום", shoot_on: "יום צילום", shoot_location: "מיקום", raw_url: "חומר גולמי", raw_url_2: "חומר גולמי נוסף",
  editor_id: "עורך", deadline: "דדליין", edited_url: "תיקייה ערוכה", edited_at: "סיום עריכה", videos: "קישורי סרטונים", links: "קישורים נוספים", editor_notes: "הערות העורך", price: "סכום ללקוח", vat: "מע״מ",
  paid: "שולם", paid_on: "תאריך תשלום", payment_url: "קישור לתשלום", invoice_url: "חשבונית מס", editor_pay: "תשלום לעורך", editor_paid_on: "שולם לעורך",
  split: "עורכים נוספים", split_work: "עבודה של עורך נוסף", editor_which: "הסרטונים של העורך הראשי",
  photographer_pay: "תשלום לצלם", photographer_paid_on: "שולם לצלם", client_id: "לקוח",
};
async function historyDialog(p) {
  let rows;
  try { rows = must(await sb.from("events").select("*").eq("project_id", p.id).order("id", { ascending: false }).limit(300)); }
  catch (e) { return toast(say(e)); }
  const val = (k, v) => {
    if (v == null || v === "") return "ריק";
    if (k === "editor_id" || k === "photographer_id") return nameOf(v) || "הוסר";
    if (k === "supplier_id") return supplierOf(v) || "הוסר";
    if (k === "client_id") return by(S.clients, v)?.name || "הוסר";
    if (v === "true" || v === "false") return v === "true" ? "כן" : "לא";
    if (/_url|_url_2/.test(k)) return "קישור";
    if (k === "videos" || k === "links") return `קישורים: ${JSON.parse(v).length}`;
    if (k === "split") return JSON.parse(v).map((x) => `${nameOf(x.editor_id)}: ${stylesText(x)}, ${money(x.pay)}${x.paid_on ? " (שולם)" : ""}`).join(" + ") || "אין";
    if (k === "split_work") return Object.entries(JSON.parse(v)).map(([id, w]) => `${nameOf(id)}: ${w.edited_at ? "הסתיים" : "בעבודה"}${w.edited_url ? ", יש תיקייה" : ""}${w.links?.length ? `, קישורים: ${w.links.length}` : ""}`).join(" + ") || "ריק";
    if (k === "month") return monthName(v);
    if (k === "edited_at") return new Date(v).toLocaleDateString("he-IL");
    if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return fmt(v);
    return v;
  };
  const d = dialog("pop big", h("form", { method: "dialog" }, h("h2", {}, "תיעוד: " + clientOf(p).name),
    h("ul", { class: "log" }, rows.map((r) => h("li", {}, h("small", {}, new Date(r.at).toLocaleString("he-IL", { dateStyle: "short", timeStyle: "short" }), r.actor && " · " + r.actor),
      h("span", {}, h("b", {}, FIELD_NAMES[r.field] || r.field), r.field !== "created" && `: ${val(r.field, r.old)} ← ${val(r.field, r.new)}`)))),
    h("button", { class: "btn" }, "סגירה")));
  return d;
}

/* ---------- עורכים וצלמים ---------- */

// אותה תצוגה לאיש הצוות ולמנהל. אצל איש צוות הנתונים מגיעים מ-my_work, ואצל המנהל מהטבלאות.
// בפרויקט מחולק כל עורך רואה רק את החלק שלו.
const worksOn = (p, kind, id) => (kind === "editor" ? hasEditor(p, id) : p.photographer_id === id);
const asWork = (p, kind, id) => {
  const c = clientOf(p);
  const base = { client_name: c.name, occupation: c.occupation, phone: c.phone };
  const x = kind === "editor" && p.split.find((y) => y.editor_id === id);
  if (x) {
    const w = shareWork(p, x);
    return { ...p, ...base, ...x, ...w, editor_notes: w.notes, videos_total: total4(x), pay_on: x.paid_on, split: [] };
  }
  if (kind === "editor") return { ...rest(p), ...base, which: p.editor_which, pay: p.editor_pay, pay_on: p.editor_paid_on, split: [] };
  return { ...p, client_name: c.name, occupation: c.occupation, phone: c.phone, pay: p[kind + "_pay"], pay_on: p[kind + "_paid_on"] };
};
function teamPage(main, kind) {
  const people = kind === "editor" ? editors() : photographers();
  const tabs = h("div", { class: "people", role: "group" }), box = h("div");
  S.draw = () => {
    const show = people.map((x) => by(S.staff, x.id)).filter((x) => x && (x.active || S.projects.some((p) => worksOn(p, kind, x.id))));
    if (!show.length) return box.replaceChildren(empty("עוד אין אנשים כאן. מוסיפים אותם בהגדרות."));
    if (!show.some((x) => x.id === S.person[kind])) S.person[kind] = show[0].id;
    const jobs = (x) => S.projects.filter((p) => worksOn(p, kind, x.id)).map((p) => asWork(p, kind, x.id));
    tabs.replaceChildren(...show.map((x) => h("button", { type: "button", class: "c" + x.color, "aria-pressed": String(S.person[kind] === x.id), onclick: () => { S.person[kind] = x.id; S.draw(); } },
      x.name, " ", h("b", {}, jobs(x).filter((p) => !workDone(p, kind)).length))));
    const me = by(show, S.person[kind]);
    workView(box, kind, jobs(me), me.color, (w) => projectPanel(by(S.projects, w.id)));
  };
  main.append(tabs, box);
  S.draw();
}
function myPage(main) {
  const box = h("div");
  S.draw = () => workView(box, S.me.kind, S.me.work, S.me.color, (w) => workPanel(w));
  main.append(box);
  S.draw();
}
const workDone = (p, kind) => (kind === "editor" ? !!p.edited_at : !!p.raw_url);

function workView(box, kind, all, color, open) {
  const ed = kind === "editor";
  const active = all.filter((p) => !workDone(p, kind));
  const owed = all.filter((p) => !p.pay_on);
  const key = ed ? "deadline" : "shoot_on";
  const list = (S.work === "open" ? active : S.work === "done" ? all.filter((p) => workDone(p, kind)) : [...all])
    .sort((a, b) => { const x = a[key] || "9", y = b[key] || "9"; return (x < y ? -1 : x > y ? 1 : he(a.client_name, b.client_name)) * (S.work === "done" ? -1 : 1); });
  const lateN = ed ? active.filter((p) => deadlineTone(p) === "late").length : 0;
  const stat = (t, v, cls) => h("div", { class: "stat " + (cls || "") }, h("span", {}, t), h("b", {}, v));
  const video = (p) => h("span", { class: "styles still" }, h("b", {}, p.videos_total), chips(p).flat().filter((x) => x && !x.classList.contains("miss")), p.which && h("small", { class: "which" }, p.which));
  const pay = (p) => td("תשלום", "g " + (p.pay_on ? "good" : ""), p.pay == null ? none("עוד לא נקבע") : h("b", { class: "date" }, money(p.pay)), h("small", {}, p.pay_on ? "שולם " + fmt(p.pay_on) : p.pay == null ? "" : "עוד לא שולם"));
  const who = (p) => h("td", { class: "who stripe" }, h("button", { type: "button", onclick: () => open(p) }, h("b", {}, p.client_name), h("span", {}, p.occupation)),
    h("button", { type: "button", class: "btn small edit", onclick: () => open(p) }, ed ? "עריכה והוספת קישורים" : "עריכה והעלאת קישור"));
  const raw2 = (p) => linkOr(p.raw_url_2, "נוסף");
  const state = (p) => {
    if (workDone(p, kind)) return h("span", { class: "tag ok" }, ed ? "הסתיים" : "החומרים עלו");
    if (ed) return h("span", { class: "tag " + (p.raw_url ? "go" : "") }, p.raw_url ? "אפשר לערוך" : "מחכה לחומרים");
    return h("span", { class: "tag " + (p.shoot_on ? "go" : "") }, !p.shoot_on ? "לא תואם" : p.shoot_on < today() ? "להעלות חומרים" : "תואם");
  };
  const heads = ed ? ["לקוח", "מצב", "סרטונים", "דדליין", "תסריטים", "דוגמאות", "חומר גולמי", "גולמי נוסף", "תיקייה ערוכה", "הערות וקישורים", "תשלום"]
    : ["לקוח", "מצב", "טלפון", "סרטונים", "תאריך צילומים", "מיקום", "תסריטים", "קישור סרטונים", "חומרים שהועלו", "תשלום"];
  box.className = "c" + color;
  box.replaceChildren(
    h("div", { class: "stats" },
      stat(ed ? "פתוחים לעריכה" : "לצילום ולהעלאה", active.length),
      ed && stat("באיחור", lateN, lateN ? "alert" : ""),
      stat("סרטונים בעבודה", sum(active, (p) => p.videos_total)),
      stat("עוד לא שולם", money(sum(owed, (p) => p.pay)))),
    h("div", { class: "tools" }, segments([["open", "פתוחים"], ["done", "הסתיימו"], ["all", "הכול"]], S.work, (v) => { S.work = v; S.draw(); })),
    list.length ? h("div", { class: "sheet" }, h("table", {}, h("thead", {}, h("tr", {}, heads.map((t, i) => h("th", { class: i ? "" : "who" }, t)))),
      h("tbody", {}, list.map((p) => h("tr", {}, who(p), td("מצב", "", state(p)),
        ed ? [td("סרטונים", "", video(p)), td("דדליין", "tone-" + deadlineTone(p), deadlineCell(p)), td("תסריטים", "", linkOr(p.creative_url, "תסריטים")), td("דוגמאות", "", linkOr(p.examples_url, "דוגמאות")),
          td("חומר גולמי", "", linkOr(p.raw_url, "גולמי")), td("גולמי נוסף", "", raw2(p)), td("תיקייה ערוכה", "", linkOr(p.edited_url, "תיקייה")),
          td("הערות וקישורים", "full extra", p.editor_notes && h("p", { title: p.editor_notes }, p.editor_notes), p.links.length > 0 && h("div", { class: "links" }, p.links.map((v, i) => link(v.url, v.title || `קישור ${i + 1}`))), !p.editor_notes && !p.links.length && none())]
        : [td("טלפון", "", p.phone ? h("a", { href: "tel:" + p.phone.replace(/[^\d+]/g, ""), dir: "ltr" }, p.phone) : none()), td("סרטונים", "", video(p)),
          td("תאריך צילומים", "", date(p.shoot_on), p.shoot_days > 1 && h("small", {}, `${p.shoot_days} ימים`)), td("מיקום", "wrap", p.shoot_location || none()),
          td("תסריטים", "", linkOr(p.creative_url, "תסריטים")), td("קישור סרטונים", "", linkOr(p.examples_url, "סרטונים")),
          td("חומרים שהועלו", "", p.raw_url || p.raw_url_2 ? h("div", { class: "links" }, p.raw_url && link(p.raw_url, "גולמי"), p.raw_url_2 && link(p.raw_url_2, "נוסף")) : none())],
        pay(p))))))
      : empty(S.work === "open" ? "אין עבודות פתוחות כרגע." : "אין כאן עבודות עדיין."));
}

// מה שאיש צוות יכול למלא בעבודה שלו
function workPanel(w) {
  const ed = S.me.kind === "editor";
  const row = (t, v) => h("div", { class: "field" }, h("span", {}, t), h("div", {}, v));
  sidePanel(w.client_name, [
    h("section", { class: "sec" }, h("h3", {}, "פרטי העבודה"),
      row("תחום עיסוק", w.occupation || none()), row("סרטונים", h("span", { class: "styles still" }, h("b", {}, w.videos_total), chips(w).flat().filter((x) => x && !x.classList.contains("miss")))),
      w.which && row("הסרטונים שלך", w.which),
      ed ? row("דדליין", deadlineCell(w)) : [row("תאריך צילומים", date(w.shoot_on)), row("טלפון", w.phone ? h("a", { href: "tel:" + w.phone.replace(/[^\d+]/g, ""), dir: "ltr" }, w.phone) : none())],
      row("תשלום", w.pay == null ? none("עוד לא נקבע") : money(w.pay)),
      !ed && [row("תסריטים", linkOr(w.creative_url, "פתיחה")), row("קישור סרטונים", linkOr(w.examples_url, "פתיחה"))]),
    ed ? [h("section", { class: "sec" }, h("h3", {}, "עריכה"),
      linkField("edited_url", "קישור לתיקייה הערוכה", w.edited_url), videoList(w.videos),
      h("label", { class: "check wide" }, h("input", { type: "checkbox", name: "done", checked: !!w.edited_at }), "סיימתי לערוך את כל הסרטונים")),
    h("section", { class: "sec" }, h("h3", {}, "הערות וקישורים"), notesField(w.editor_notes, "הערות, גם גל רואה אותן"), linkList(w.links)),
    h("section", { class: "sec" }, h("h3", {}, "חומרים"), h("p", { class: "wide sub" }, "שינוי כאן מתעדכן אצל כולם."),
      linkField("creative_url", "תסריטים", w.creative_url), linkField("examples_url", "סרטונים לדוגמה", w.examples_url),
      linkField("raw_url", "חומר גולמי", w.raw_url), linkField("raw_url_2", "חומר גולמי נוסף", w.raw_url_2))]
      : h("section", { class: "sec" }, h("h3", {}, "מה אני ממלא"),
        field("מיקום הצילומים", text("shoot_location", w.shoot_location, { maxlength: 300 }), "wide"),
        linkField("raw_url", "קישור לחומרים של הלקוח", w.raw_url), linkField("raw_url_2", "קישור נוסף, אם צריך", w.raw_url_2)),
  ], {
    save: async (f) => {
      const part = {};
      if (ed) {
        const url = readLink(f, "edited_url"), videos = readVideos(f, Math.max(w.videos_total, w.videos.length));
        if (f.done.checked && !url && !videos.length) throw show("כדי לסיים צריך קישור לתיקייה הערוכה או לסרטונים.");
        for (const k of ["creative_url", "examples_url", "raw_url", "raw_url_2", "edited_url"]) { const u = readLink(f, k); if (u !== w[k]) part[k] = u; }
        const links = readLinks(f), note = f.editor_notes.value.trim();
        if (!sameList(links, w.links, ["title", "url"])) part.links = links;
        if (note !== w.editor_notes) part.editor_notes = note;
        if (!sameList(videos, w.videos, ["title", "style", "url"])) part.videos = videos;
        if (f.done.checked !== !!w.edited_at) part.done = f.done.checked;
      } else {
        for (const k of ["raw_url", "raw_url_2"]) { const u = readLink(f, k); if (u !== w[k]) part[k] = u; }
        const l = f.shoot_location.value.trim();
        if (l !== w.shoot_location) part.shoot_location = l;
      }
      if (Object.keys(part).length) must(await sb.rpc("my_update", { project: w.id, patch: part }));
      toast("נשמר");
    },
  });
}

/* ---------- תשלומים ---------- */

const statuses = [["due", "מי חייב"], ["paid", "שילמו"], ["all", "הכול"]];
function paymentsPage(main) {
  const box = h("div"), nav = monthNav(false);
  const seg = h("span");
  S.allMonths = false;
  S.draw = () => {
    seg.replaceChildren(segments(statuses, S.pay, (v) => { S.pay = v; S.draw(); }));
    const f = S.f.supplier;
    const rows = S.projects.filter((p) => (p.month === S.month || (p.month < S.month && !p.paid)) && (!f || p.supplier_id === f) && matches(S.q, clientOf(p).name, clientOf(p).phone));
    const wanted = (g) => S.pay === "all" || (S.pay === "due" ? g.due.length : !g.due.length);
    const shared = [...Map.groupBy(rows.filter(oneInvoice), (p) => p.month + p.supplier_id).values()]
      .map((l) => ({ s: by(S.suppliers, l[0].supplier_id), month: l[0].month, list: l.sort((a, b) => he(clientOf(a).name, clientOf(b).name)), due: l.filter((p) => !p.paid) }))
      .filter(wanted).sort((a, b) => (a.month < b.month ? 1 : a.month > b.month ? -1 : he(a.s.name, b.s.name)));
    const groups = [...Map.groupBy(rows.filter((p) => !oneInvoice(p)), (p) => p.client_id)].map(([id, list]) => ({ c: by(S.clients, id), list: list.sort((a, b) => (a.month < b.month ? -1 : 1)), due: list.filter((p) => !p.paid) }))
      .filter((g) => g.c && wanted(g)).sort((a, b) => he(a.c.name, b.c.name));
    const due = rows.filter((p) => !p.paid), got = rows.filter((p) => p.paid);
    const stat = (t, v, cls, sub) => h("div", { class: "stat " + (cls || "") }, h("span", {}, t), h("b", {}, v), sub && h("small", {}, sub));
    box.replaceChildren(h("div", { class: "stats" },
      stat("נשאר לגבות, כולל מע״מ", money(sum(due, withVat)), "", `${money(sum(due, (p) => p.price))} לפני מע״מ`),
      stat("נגבה, כולל מע״מ", money(sum(got, withVat)), "", `על פרויקטים של ${monthName(S.month)}`)),
      ...shared.map(supplierBill),
      groups.length ? h("div", { class: "bills" }, groups.map(bill)) : shared.length ? "" : empty(S.pay === "due" ? "אף אחד לא חייב כרגע." : "אין כאן לקוחות בחודש הזה."));
  };
  main.append(h("div", { class: "tools" }, nav, seg, searchBox("חיפוש לקוח"),
    select("כל הספקים", S.f.supplier, [["", "כל הספקים"], ...S.suppliers.map((s) => [s.id, s.name])], (v) => { S.f.supplier = v; S.draw(); })), box);
  S.draw();
}
// פירוט לפי מחיר ליחידה, רק כשהוא באמת מסתכם לסכום השמור
const lines = (p) => STYLE_KEYS.filter((s) => n(p, s)).map((s) => {
  const u = unitPrice(p.supplier_id, p.videos_total, s);
  return !p.price_manual && listPrice(p) === Number(p.price) ? `${n(p, s)} ${STYLES[s]} × ${money(u)}` : `${n(p, s)} ${STYLES[s]}`;
});
function bill({ c, list, due }) {
  const dates = (p) => [["קריאייטיב", p.creative_on], ["צילום", p.shoot_on], ["דדליין", p.deadline], ["נערך", editedOn(p)], ["שולם", p.paid_on]].filter(([, d]) => d);
  return h("article", { class: "bill" },
    h("header", {}, h("button", { type: "button", class: "name", onclick: () => clientPanel(c) }, c.name),
      c.phone && h("a", { href: "tel:" + c.phone.replace(/[^\d+]/g, ""), dir: "ltr" }, c.phone),
      h("div", { class: "total" }, due.length ? [h("b", {}, money(sum(due, withVat))), h("small", {}, `${money(sum(due, (p) => p.price))} לפני מע״מ`)] : h("span", { class: "tag ok" }, "שולם"))),
    list.map((p) => h("div", { class: "job " + (p.paid ? "good" : "") },
      h("div", { class: "jobhead" }, h("button", { type: "button", class: "name", onclick: () => projectPanel(p) }, monthName(p.month)),
        h("span", { class: "sub" }, [supplierOf(p.supplier_id), stageOf(p)].filter(Boolean).join(" · ")),
        h("button", { type: "button", class: "st " + (p.paid ? "ok" : "no"), onclick: () => togglePaid(p) }, p.paid ? "שולם" : "לא שולם")),
      h("p", {}, p.videos_total + " סרטונים: ", lines(p).join(" + ") || "עוד לא נבחרו סוגים", " = ", h("b", {}, money(p.price)), p.price_manual && " (סכום ידני)"),
      classified(p) < p.videos_total && h("p", { class: "warn" }, `ל-${p.videos_total - classified(p)} סרטונים עוד אין סוג, ולכן הם לא בחישוב.`),
      h("p", { class: "sub" }, dates(p).map(([t, d]) => `${t} ${fmt(d)}`).join(" · ")),
      h("div", { class: "links" }, folderLinks(p, "כל הסרטונים"), folders(p).flatMap((x) => x.videos).filter((v) => v.url).map((v, i) => link(v.url, v.title || `סרטון ${i + 1}`)),
        p.payment_url && link(p.payment_url, "קישור תשלום"), p.invoice_url && link(p.invoice_url, "חשבונית מס"),
        h("button", { type: "button", class: "open", onclick: () => historyDialog(p) }, "תיעוד")))),
    due.length > 0 && h("footer", {}, h("button", { type: "button", class: "btn main", onclick: () => billDialog(c, due) }, "הודעת תשלום ללקוח")));
}
// חשבונית אחת לספק על כל הלקוחות שלו באותו חודש
function supplierBill({ s, month, list, due }) {
  const invoices = [...new Set(list.map((p) => p.invoice_url).filter(Boolean))];
  const unready = list.filter((p) => classified(p) < p.videos_total).length;
  const total = due.length ? due : list;
  return fold("bill" + s.id + month, `${s.name}, ${monthName(month)}`,
    [count(new Set(list.map((p) => p.client_id)).size, "לקוח אחד", "לקוחות"), count(sum(list, (p) => p.videos_total), "סרטון אחד", "סרטונים"), "חשבונית אחת", due.length && due.length < list.length && `שולמו ${list.length - due.length} מתוך ${list.length}`].filter(Boolean).join(" · "),
    [h("b", {}, money(gross(total))), h("small", {}, due.length ? `${money(net(total))} לפני מע״מ` : "שולם")],
    [h("div", { class: "sheet" }, h("table", {}, h("thead", {}, h("tr", {}, ["לקוח", "סרטונים", "שלב", "קישורים", "לפני מע״מ", "מצב"].map((t, i) => h("th", { class: i ? "" : "who" }, t)))),
      h("tbody", {}, list.map((p) => h("tr", {}, h("td", { class: "who" }, h("button", { type: "button", onclick: () => projectPanel(p) }, h("b", {}, clientOf(p).name), h("span", {}, clientOf(p).occupation))),
        td("סרטונים", "", h("span", { class: "styles still" }, h("b", {}, p.videos_total), chips(p))), td("שלב", "", stageOf(p)),
        td("קישורים", "", h("div", { class: "links" }, folderLinks(p, "סרטונים"), h("button", { type: "button", class: "open", onclick: () => historyDialog(p) }, "תיעוד"))),
        td("לפני מע״מ", "date", money(p.price)),
        td("מצב", p.paid ? "good" : "bad", h("button", { type: "button", class: "st " + (p.paid ? "ok" : "no"), onclick: () => togglePaid(p) }, p.paid ? "שולם" : "לא שולם"))))),
      h("tfoot", {}, h("tr", {}, h("td", { class: "who" }, "סה״כ"), h("td", { class: "full", colspan: 5 }, `${money(net(list))} לפני מע״מ · מע״מ ${money(round(gross(list) - net(list)))} · `, h("b", {}, money(gross(list)))))))),
      unready > 0 && h("p", { class: "warn" }, `ב-${count(unready, "פרויקט אחד", "פרויקטים")} חסרים סוגי סרטונים, ולכן הסכום עוד לא סופי.`),
      h("div", { class: "row" }, due.length > 0 && [
        h("button", { type: "button", class: "btn main", onclick: () => billDialog(s, due, true) }, "הודעת תשלום אחת"),
        h("button", { type: "button", class: "btn", onclick: async () => {
          if (!await ask(`לסמן את כל ${s.name} כשולם?`, `${count(due.length, "פרויקט אחד", "פרויקטים")} של ${monthName(month)}, בסך ${money(gross(due))} כולל מע״מ, יסומנו כשולמו היום.`, "סימון הכול כשולם")) return;
          groupPatch(due, { paid: true }, "הכול סומן כשולם");
        } }, "סימון הכול כשולם")],
        h("button", { type: "button", class: "btn", onclick: () => invoiceDialog(s, month, list, invoices[0]) }, "קישור לחשבונית"),
        invoices.map((u) => link(u, "פתיחת החשבונית")))]);
}
async function groupPatch(list, row, done) {
  try {
    const got = must(await sb.from("projects").update(row).in("id", list.map((p) => p.id)).select("id"));
    toast(got.length === list.length ? done : "חלק מהפרויקטים לא עודכנו. כדאי לבדוק אותם.");
  } catch (e) { console.error(e); toast(say(e)); }
  await sync().catch((e) => { console.error(e); toast(say(e)); });
}
function invoiceDialog(s, month, list, url) {
  const d = dialog("pop", h("form", { novalidate: true, onsubmit: submit(async (f) => {
    const u = readLink(f, "invoice");
    d.close();
    await groupPatch(list, { invoice_url: u }, "החשבונית נשמרה בכל הפרויקטים");
  }) }, h("h2", {}, `חשבונית: ${s.name}, ${monthName(month)}`),
    field("קישור לחשבונית מס, לכל הלקוחות ביחד", text("invoice", url, { dir: "ltr", inputmode: "url", placeholder: "https://" })),
    h("p", { class: "err", role: "alert" }),
    h("div", { class: "row" }, h("button", { type: "submit", class: "btn main" }, "שמירה"), h("button", { type: "button", class: "btn", onclick: () => d.close() }, "ביטול"))));
}
const waNumber = (phone) => {
  const d = phone.replace(/\D/g, "").replace(/^00/, "");
  return d.startsWith("0") ? "972" + d.slice(1) : d;
};
// c הוא לקוח, או ספק שמקבל הודעה אחת על כל הלקוחות שלו
function billDialog(c, due, supplier) {
  const picked = new Set(due.map((p) => p.id));
  const url = text("payment", due.find((p) => p.payment_url)?.payment_url, { dir: "ltr", inputmode: "url", placeholder: "https://", oninput: () => write() });
  const msg = h("textarea", { rows: 11, "aria-label": "ההודעה ללקוח" });
  const chosen = () => due.filter((p) => picked.has(p.id));
  const write = () => {
    const l = chosen();
    const before = net(l), all = gross(l);
    let u = null;
    try { u = cleanUrl(url.value); } catch { /* עוד באמצע הקלדה */ }
    msg.value = [`היי ${c.name}, זה הסיכום לתשלום${supplier ? " על " + monthName(due[0].month) : ""}:`, "",
      ...l.flatMap((p) => [`${supplier ? clientOf(p).name : monthName(p.month)}, ${p.videos_total} סרטונים${classified(p) ? ` (${stylesText(p)})` : ""}: ${money(p.price)}`,
        ...folders(p).flatMap((x) => (x.url ? ["לצפייה: " + x.url] : x.videos.filter((v) => v.url).map((v, i) => `${v.title || "סרטון " + (i + 1)}: ${v.url}`))), ""]),
      `סה״כ לפני מע״מ: ${money(before)}`, `מע״מ: ${money(round(all - before))}`, `לתשלום: ${money(all)}`, ...(u ? ["", "קישור לתשלום: " + u] : [])].join("\n");
  };
  const keep = async () => {
    const u = readLink({ payment: url }, "payment");
    const ids = chosen().filter((p) => (p.payment_url || null) !== u).map((p) => p.id);
    if (u && ids.length) { must(await sb.from("projects").update({ payment_url: u }).in("id", ids)); await sync(); }
  };
  const run = (fn) => async () => { try { await fn(); await keep(); } catch (e) { toast(e.show || say(e)); } };
  const d = dialog("pop big", h("form", { onsubmit: (e) => e.preventDefault() }, h("h2", {}, "הודעת תשלום: " + c.name),
    due.length > 1 && h("div", {}, due.map((p) => h("label", { class: "check" }, h("input", { type: "checkbox", checked: true, onchange: (e) => { picked[e.target.checked ? "add" : "delete"](p.id); write(); } }), `${supplier ? clientOf(p).name : monthName(p.month)}, ${money(withVat(p))} כולל מע״מ`))),
    field("קישור לתשלום", url), field("ההודעה, אפשר לערוך", msg),
    h("div", { class: "row" },
      h("button", { type: "button", class: "btn main", onclick: run(async () => { await navigator.clipboard.writeText(msg.value).then(() => toast("ההודעה הועתקה"), () => { msg.select(); toast("אפשר להעתיק את הטקסט המסומן"); }); }) }, "העתקת ההודעה"),
      (c.phone || supplier) && h("button", { type: "button", class: "btn", onclick: run(async () => { window.open(`https://wa.me/${supplier ? "" : waNumber(c.phone)}?text=${encodeURIComponent(msg.value)}`, "_blank", "noopener"); }) }, "פתיחה בוואטסאפ"),
      h("button", { type: "button", class: "btn", onclick: () => d.close() }, "סגירה"))));
  write();
}

/* ---------- ניהול עסק ---------- */

function businessPage(main) {
  const box = h("div"), nav = h("div", { class: "tools" });
  S.allMonths = false;
  const head = () => nav.replaceChildren(monthNav(false), segments([[false, "חודש"], [true, "כל השנה"]], S.year, (v) => { S.year = v; head(); S.draw(); }));
  S.draw = () => {
    const list = S.projects.filter((p) => (S.year ? p.month.slice(0, 4) === S.month.slice(0, 4) : p.month === S.month));
    const mine = (p) => by(S.staff, p.photographer_id)?.is_admin;
    const ed = (p) => (p.editor_id ? Number(p.editor_pay) || 0 : 0) + sum(p.split, (x) => x.pay);
    const ph = (p) => (p.photographer_id && (S.ownShoots || !mine(p)) ? Number(p.photographer_pay) || 0 : 0);
    const inc = (p) => Number(p.price);
    const tot = (l) => ({ inc: sum(l, inc), ed: sum(l, ed), ph: sum(l, ph), get net() { return this.inc - this.ed - this.ph; } });
    const all = tot(list);
    const pct = (t) => (t.inc ? Math.round((t.net / t.inc) * 100) + "%" : "");
    const stat = (t, v, cls, sub) => h("div", { class: "stat " + (cls || "") }, h("span", {}, t), h("b", {}, v), sub && h("small", {}, sub));
    const noRate = list.filter((p) => p.photographer_id && p.photographer_pay == null && (S.ownShoots || !mine(p))).length;
    const noEditor = list.filter((p) => !p.editor_id).length, noPhotographer = list.filter((p) => !p.photographer_id).length;
    const noStyle = list.filter((p) => classified(p) < p.videos_total).length;
    const gaps = [noStyle && `בלי סוגי סרטונים: ${noStyle}`, noEditor && `בלי עורך: ${noEditor}`, noPhotographer && `בלי צלם: ${noPhotographer}`, noRate && `בלי תשלום לצלם: ${noRate}`].filter(Boolean);
    const clients = [...Map.groupBy(list, (p) => p.client_id)].map(([id, l]) => ({ c: by(S.clients, id), l, t: tot(l) })).filter((x) => x.c).sort((a, b) => b.t.net - a.t.net);
    const team = S.staff.map((s) => {
      const k = s.kind, l = list.filter((p) => worksOn(p, k, s.id)).map((p) => asWork(p, k, s.id));
      const open = l.filter((p) => !p.pay_on);
      return { s, k, l, open, all: sum(l, (p) => p.pay), due: sum(open, (p) => p.pay) };
    }).filter((x) => x.l.length && !(x.s.is_admin && !S.ownShoots));
    box.replaceChildren(
      h("div", { class: "stats" }, stat("הכנסות", money(all.inc), "", "נגבו " + money(sum(list.filter((p) => p.paid), inc))), stat("עורכים", money(all.ed)), stat("צלמים", money(all.ph)),
        stat("רווח", money(all.net), all.net < 0 ? "alert" : "win", pct(all) && pct(all) + " מההכנסות")),
      h("p", { class: "sub" }, "כל הסכומים לפני מע״מ. נספרים כל הפרויקטים, גם מה שעוד לא שולם."),
      h("label", { class: "check" }, h("input", { type: "checkbox", checked: S.ownShoots, onchange: (e) => { S.ownShoots = e.target.checked; S.draw(); } }), "לחשב גם את ימי הצילום שלי כהוצאה"),
      h("p", { class: "warn", hidden: !gaps.length }, "הרווח עוד לא סופי. פרויקטים " + gaps.join(" · ")),
      h("h2", {}, "רווח לפי לקוח"),
      clients.length ? h("div", { class: "sheet" }, h("table", {}, h("thead", {}, h("tr", {}, ["לקוח", "סרטונים", "הכנסה", "עורך", "צלם", "רווח", "אחוז"].map((t, i) => h("th", { class: i ? "" : "who" }, t)))),
        h("tbody", {}, clients.map(({ c, l, t }) => h("tr", {}, h("td", { class: "who" }, h("button", { type: "button", onclick: () => (l.length === 1 ? projectPanel(l[0]) : clientPanel(c)) }, h("b", {}, c.name),
          h("span", {}, [...new Set(l.map((p) => supplierOf(p.supplier_id)).filter(Boolean))].join(", ")))),
          td("סרטונים", "date", sum(l, (p) => p.videos_total)), td("הכנסה", "date", money(t.inc)),
          td("עורך", "date", money(t.ed), h("small", {}, [...new Set(l.flatMap(editorNames))].join(", "))),
          td("צלם", "date", money(t.ph), h("small", {}, [...new Set(l.map((p) => nameOf(p.photographer_id)).filter(Boolean))].join(", "))),
          td("רווח", "date " + (t.net < 0 ? "bad" : "good"), h("b", {}, money(t.net))), td("אחוז", "date", pct(t) || none())))))) : empty("אין פרויקטים בתקופה הזו."),
      ...(team.length > 0 ? [h("h2", {}, "תשלומים לצוות"), h("div", { class: "list" }, team.map((x) => h("div", { class: "item c" + x.s.color },
        h("div", { class: "id" }, h("b", { class: "dot" }, x.s.name), h("span", {}, `${x.l.length === 1 ? "פרויקט אחד" : x.l.length + " פרויקטים"} · סה״כ ${money(x.all)}`)),
        x.due > 0 ? [h("b", { class: "date" }, "נשאר לשלם " + money(x.due)), h("button", { type: "button", class: "btn small", onclick: async () => {
          if (!await ask(`לסמן ששילמת ל${x.s.name}?`, `${money(x.due)} יסומנו כשולמו היום, והם יראו את זה בחלונית שלהם.`, "סימון כשולם")) return;
          const got = x.open.filter((p) => p.pay != null).map((p) => by(S.projects, p.id)), main = got.filter((p) => p[x.k + "_id"] === x.s.id);
          try {
            if (main.length) must(await sb.from("projects").update({ [x.k + "_paid_on"]: today() }).in("id", main.map((p) => p.id)));
            for (const p of got.filter((q) => !main.includes(q)))
              must(await sb.from("projects").update({ split: p.split.map((y) => (y.editor_id === x.s.id ? { ...y, paid_on: today() } : y)) }).eq("id", p.id));
            toast("סומן");
          } catch (e) { toast(say(e)); }
          await sync();
        } }, "שולם")] : h("span", { class: "tag ok" }, "הכול שולם"))))] : []));
  };
  head();
  main.append(nav, box);
  S.draw();
}

/* ---------- הגדרות ---------- */

function settingsPage(main) {
  const box = h("div", { class: "narrow" });
  S.draw = () => {
    const num = (v, label, ph) => h("input", { type: "number", min: 0, step: "0.01", inputmode: "decimal", value: v ?? "", placeholder: ph ?? "", "aria-label": label });
    const priceRows = [];
    for (const s of [{ id: null, name: "מחירון רגיל" }, ...S.suppliers]) for (const pack of s.only_tens ? [10] : [5, 10])
      priceRows.push({ s, pack, cells: STYLE_KEYS.map((st) => {
        const row = S.client_prices.find((x) => x.supplier_id === s.id && x.pack === pack && x.style === st);
        const base = S.client_prices.find((x) => x.supplier_id === null && x.pack === pack && x.style === st);
        return { st, row, inp: num(row?.price, `${s.name}, חבילה של ${pack}, ${STYLES[st]}`, s.id ? base?.price : "") };
      }) });
    const eCells = STYLE_KEYS.map((st) => ({ st, inp: num(S.editor_rates.find((r) => r.style === st)?.price, "עורך, " + STYLES[st]) }));
    const pRows = [5, 10].map((pack) => ({ pack, cells: STYLE_KEYS.map((st) => ({ st, inp: num(S.photographer_rates.find((r) => r.pack === pack && r.style === st)?.price, `צלם, חבילה של ${pack}, ${STYLES[st]}`, "אין") })) }));
    const vat = num(S.settings[0]?.vat, "מע״מ באחוזים");
    const grid = (first, rows) => h("div", { class: "sheet" }, h("table", { class: "grid" }, h("thead", {}, h("tr", {}, h("th", {}, first), STYLE_KEYS.map((s) => h("th", {}, STYLES[s])))),
      h("tbody", {}, rows.map(([t, cells]) => h("tr", {}, h("td", {}, t), cells.map((c) => h("td", { "data-l": STYLES[c.st] }, c.inp)))))));
    const val = (inp) => { const v = inp.value.trim(); if (v === "") return null; const x = Number(v); if (!(x >= 0)) { inp.focus(); throw show("אחד הסכומים לא תקין."); } return x; };
    const save = async (f) => {
      const up = [], del = [];
      for (const r of priceRows) for (const c of r.cells) {
        const v = val(c.inp);
        if (v == null && c.row) { if (!r.s.id) { c.inp.focus(); throw show("במחירון הרגיל צריך סכום בכל תא."); } del.push(c.row.id); }
        else if (v != null && v !== Number(c.row?.price ?? NaN)) up.push({ supplier_id: r.s.id, pack: r.pack, style: c.st, price: v });
      }
      const er = eCells.map((c) => ({ style: c.st, price: val(c.inp) }));
      if (er.some((r) => r.price == null)) throw show("חסר תעריף לעורכים.");
      const pr = pRows.flatMap((r) => r.cells.map((c) => ({ pack: r.pack, style: c.st, price: val(c.inp) })));
      const v = val(vat);
      if (v == null || v > 100) throw show("אחוז המע״מ לא תקין.");
      if (up.length) must(await sb.from("client_prices").upsert(up, { onConflict: "supplier_id,pack,style" }));
      if (del.length) must(await sb.from("client_prices").delete().in("id", del));
      must(await sb.from("editor_rates").upsert(er));
      const has = pr.filter((r) => r.price != null);
      if (has.length) must(await sb.from("photographer_rates").upsert(has));
      for (const r of pr.filter((x) => x.price == null && S.photographer_rates.some((y) => y.pack === x.pack && y.style === x.style)))
        must(await sb.from("photographer_rates").delete().eq("pack", r.pack).eq("style", r.style));
      must(await sb.from("settings").update({ vat: v }).eq("id", true));
      if (f.reprice.checked) { const k = must(await sb.rpc("reprice_open")); toast(`המחירון נשמר, ועודכנו ${k} פרויקטים פתוחים`); } else toast("המחירון נשמר");
      await sync();
    };
    box.replaceChildren(
      h("div", { class: "headrow" }, h("div", {}, h("h2", {}, "צוות"), h("p", { class: "sub" }, "ממלאים מייל, שולחים קישור כניסה בוואטסאפ, וכל אחד רואה רק את החלונית שלו.")),
        h("button", { class: "btn main", onclick: () => staffDialog(null) }, "הוספת איש צוות")),
      h("div", { class: "list" }, S.staff.map((s) => h("div", { class: "item c" + s.color + (s.active ? "" : " off") },
        h("div", { class: "id" }, h("b", { class: "dot" }, s.name), h("span", {}, s.kind === "editor" ? "עורך" + (s.advanced ? ", כולל אדוונס ופרימיום" : "") : "צלם", s.is_admin && ", מנהל המערכת",
          " · ", !s.active ? "לא פעיל" : s.user_id ? s.email : s.email ? s.email + " · עוד לא נכנס" : "חסר מייל")),
        s.active && !s.is_admin && s.email && h("button", { class: "btn small", onclick: () => sendLink(s) }, s.user_id ? "קישור לסיסמה חדשה" : "קישור כניסה"),
        h("button", { class: "btn small", onclick: () => staffDialog(s) }, "עריכה")))),
      h("div", { class: "headrow" }, h("div", {}, h("h2", {}, "ספקים"), h("p", { class: "sub" }, "רק אתה רואה את הספקים.")),
        h("button", { class: "btn", onclick: () => supplierDialog(null) }, "ספק חדש")),
      h("div", { class: "list" }, S.suppliers.map((s) => h("div", { class: "item" }, h("div", { class: "id" }, h("b", {}, s.name),
        h("span", {}, `ברירת מחדל ${s.default_videos} סרטונים${s.only_tens ? " · רק חבילות של 10" : ""}${s.one_invoice ? " · חשבונית אחת לכל הלקוחות" : ""}`)), h("button", { class: "btn small", onclick: () => supplierDialog(s) }, "עריכה")))),
      h("form", { class: "narrow", onsubmit: submit(save), novalidate: true },
        h("div", {}, h("h2", {}, "מחיר לסרטון ללקוח, לפני מע״מ"), h("p", { class: "sub" }, "מ-10 סרטונים ומעלה לפי חבילה של 10, ופחות מזה לפי חבילה של 5. תא ריק אצל ספק מקבל את המחיר הרגיל.")),
        grid("חבילה", priceRows.map((r) => [h("span", {}, h("b", {}, r.s.name), ` ${r.pack} סרטונים`), r.cells])),
        h("div", {}, h("h2", {}, "תשלום לעורך, לסרטון")), grid("", [["לכל עורך", eCells]]),
        h("div", {}, h("h2", {}, "תשלום לצלם, לחבילה שלמה"), h("p", { class: "sub" }, "חל כשכל החבילה מאותו סוג. בכל מקרה אחר ממלאים סכום ידני בפרויקט.")),
        grid("חבילה", pRows.map((r) => [`${r.pack} סרטונים`, r.cells])),
        field("מע״מ באחוזים", vat, "short"),
        h("label", { class: "check" }, h("input", { type: "checkbox", name: "reprice" }), "לעדכן גם פרויקטים קיימים שהלקוח עוד לא שילם עליהם"),
        h("p", { class: "err", role: "alert" }), h("div", {}, h("button", { type: "submit", class: "btn main" }, "שמירת המחירון"))));
  };
  main.append(box);
  S.draw();
}

async function sendLink(s) {
  try {
    const { token } = await api("staff_link", { id: s.id });
    showSecret("קישור ל" + s.name, `הקישור עובד פעם אחת, במשך 7 ימים, ומיועד רק ל${s.name}. נכנסים איתו, קובעים סיסמה ורואים את החלונית האישית.`, inviteUrl(token));
  } catch (e) { toast(say(e)); }
}
function staffDialog(s) {
  const isNew = !s;
  s = s || { name: "", email: "", kind: "editor", advanced: false, color: S.staff.length % 10, active: true };
  let color = s.color;
  const colors = h("div", { class: "colors" });
  const draw = () => colors.replaceChildren(...Array.from({ length: 10 }, (_, i) => h("button", { type: "button", class: "c" + i, "aria-label": `צבע ${i + 1}`, "aria-pressed": String(i === color), onclick: () => { color = i; draw(); } })));
  draw();
  const adv = h("label", { class: "check" }, h("input", { type: "checkbox", name: "advanced", checked: s.advanced }), "עושה גם אדוונס ופרימיום");
  const kind = select("תפקיד", s.kind, [["editor", "עורך"], ["photographer", "צלם"]], (v) => { adv.hidden = v !== "editor"; });
  kind.disabled = !isNew;
  adv.hidden = s.kind !== "editor";
  const d = dialog("pop", h("form", { novalidate: true, onsubmit: submit(async (f) => {
    const body = { name: f.name.value, email: f.email.value, advanced: kind.value === "editor" && f.advanced.checked, color };
    if (isNew) await api("staff_add", { ...body, kind: kind.value }); else await api("staff_update", { ...body, id: s.id });
    d.close(); await sync(); toast("נשמר");
  }) }, h("h2", {}, isNew ? "איש צוות חדש" : s.name),
    field("שם", text("name", s.name, { maxlength: 80 })),
    field("מייל" + (s.user_id ? " (נעול אחרי הכניסה הראשונה)" : ""), h("input", { type: "email", name: "email", dir: "ltr", value: s.email || "", disabled: !!s.user_id, autocomplete: "off" })),
    field("תפקיד", kind), adv, h("div", { class: "field" }, h("span", {}, "צבע בטבלאות"), colors),
    h("p", { class: "err", role: "alert" }),
    h("div", { class: "row" }, h("button", { type: "submit", class: "btn main" }, "שמירה"), h("button", { type: "button", class: "btn", onclick: () => d.close() }, "ביטול"),
      !isNew && !s.is_admin && h("button", { type: "button", class: "btn " + (s.active ? "danger" : ""), onclick: async () => {
        if (s.active && !await ask(`להשבית את ${s.name}?`, "הגישה למערכת תיחסם מיד. הפרויקטים וההיסטוריה נשארים אצלך.", "השבתה", true)) return;
        try { await api("staff_active", { id: s.id, active: !s.active }); d.close(); await sync(); toast(s.active ? "הושבת" : "חזר לפעילות"); } catch (e) { toast(say(e)); }
      } }, s.active ? "השבתה" : "החזרה לפעילות"))));
}
function supplierDialog(s) {
  const isNew = !s;
  s = s || { name: "", default_videos: 5, only_tens: false, one_invoice: false };
  const d = dialog("pop", h("form", { novalidate: true, onsubmit: submit(async (f) => {
    const row = { name: f.name.value.trim(), default_videos: Math.trunc(Number(f.videos.value)), only_tens: f.tens.checked, one_invoice: f.one.checked };
    if (!row.name) throw show("חסר שם הספק.");
    if (!(row.default_videos >= 1 && row.default_videos <= 200)) throw show("כמות הסרטונים צריכה להיות בין 1 ל-200.");
    await saveRow("suppliers", s.id, row);
    d.close(); await sync(); toast("נשמר");
  }) }, h("h2", {}, isNew ? "ספק חדש" : s.name), field("שם", text("name", s.name, { maxlength: 80 })),
    field("כמות סרטונים כברירת מחדל", h("input", { type: "number", name: "videos", min: 1, max: 200, value: s.default_videos })),
    h("label", { class: "check" }, h("input", { type: "checkbox", name: "tens", checked: s.only_tens }), "רק חבילות של 10"),
    h("label", { class: "check" }, h("input", { type: "checkbox", name: "one", checked: s.one_invoice }), "חשבונית אחת לכל הלקוחות שלו"),
    h("p", { class: "err", role: "alert" }),
    h("div", { class: "row" }, h("button", { type: "submit", class: "btn main" }, "שמירה"), h("button", { type: "button", class: "btn", onclick: () => d.close() }, "ביטול"),
      !isNew && h("button", { type: "button", class: "btn danger", onclick: async () => {
        if (!await ask(`למחוק את ${s.name}?`, "גם המחירון המיוחד שלו יימחק.", "מחיקה", true)) return;
        try { must(await sb.from("suppliers").delete().eq("id", s.id)); d.close(); await sync(); toast("נמחק"); } catch (e) { toast(say(e)); }
      } }, "מחיקה"))));
}

/* ---------- התחלה ---------- */

async function start() {
  const { data } = await sb.auth.getSession();
  if (!data.session) return loginView();
  try {
    S.month = S.month || thisMonth();
    await load();
    const last = sessionStorage.getItem("studio.page");
    if (PAGES[last]) S.page = last;
    render();
    startLive();
  } catch (e) {
    console.error(e);
    if (e.message === "no_access") { await sb.auth.signOut({ scope: "local" }); return loginView(ERR.no_access); }
    app.replaceChildren(h("div", { class: "gate" }, h("div", { class: "box" }, h("h1", {}, "לא הצלחתי לטעון את הנתונים"),
      h("p", {}, "כדאי לבדוק את החיבור לאינטרנט ולנסות שוב."), h("button", { class: "btn main", onclick: start }, "לנסות שוב"))));
  }
}
sb.auth.onAuthStateChange((ev) => { if (ev === "SIGNED_OUT" && S.me) { S.me = null; stopLive(); loginView(); } });

const boot = () => {
  const inv = location.hash.match(/^#invite=([0-9a-f]{64})$/);
  return inv ? inviteView(inv[1]) : start();
};
window.addEventListener("hashchange", boot);
boot();
})();
