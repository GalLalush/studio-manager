// פונקציית השרת: ניהול אנשי צוות וקישורי כניסה. כל השאר עובר ישירות מול מסד הנתונים.
import { createClient } from "npm:@supabase/supabase-js@2";

const URL_ = Deno.env.get("SUPABASE_URL")!;
const SECRET = (() => {
  const many = Deno.env.get("SUPABASE_SECRET_KEYS");
  if (many) {
    const k = JSON.parse(many);
    const v = k.default ?? Object.values(k)[0];
    if (v) return v as string;
  }
  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
})();
const db = createClient(URL_, SECRET, { auth: { persistSession: false, autoRefreshToken: false } });

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });

class Fail extends Error {
  constructor(public code: string, public status = 400) { super(code); }
}
// deno-lint-ignore no-explicit-any
const ok = (r: { data: any; error: any }): any => {
  if (r.error) throw r.error.code === "23505" ? new Fail("already_exists", 409) : r.error;
  return r.data;
};

const token = () =>
  [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, "0")).join("");
const sha = async (s: string) =>
  [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))]
    .map((b) => b.toString(16).padStart(2, "0")).join("");
const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

type Staff = {
  id: string; user_id: string | null; email: string | null; name: string;
  kind: string; is_admin: boolean; active: boolean; advanced: boolean; color: number;
};
// deno-lint-ignore no-explicit-any
type Body = Record<string, any>;

async function requireAdmin(req: Request) {
  const jwt = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  const { data } = jwt ? await db.auth.getUser(jwt) : { data: { user: null } };
  if (!data.user) throw new Fail("not_signed_in", 401);
  const m = ok(await db.from("staff").select("id").eq("user_id", data.user.id).eq("is_admin", true).eq("active", true).maybeSingle());
  if (!m) throw new Fail("forbidden", 403);
}

async function person(id: unknown): Promise<Staff> {
  const m = ok(await db.from("staff").select("*").eq("id", str(id, 40)).maybeSingle()) as Staff | null;
  if (!m) throw new Fail("not_found", 404);
  return m;
}

const emailOf = (v: unknown) => {
  const email = str(v, 200).toLowerCase();
  if (!email) return null;
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Fail("bad_email");
  return email;
};
const details = (b: Body) => {
  const name = str(b.name, 80);
  if (!name) throw new Fail("missing_name");
  return { name, advanced: !!b.advanced, color: Math.min(9, Math.max(0, Math.trunc(Number(b.color)) || 0)) };
};

async function liveInvite(t: unknown) {
  const hash = await sha(str(t, 100));
  const inv = ok(await db.from("invites").select("token_hash, staff(*)").eq("token_hash", hash)
    .is("used_at", null).gt("expires_at", new Date().toISOString()).maybeSingle());
  const staff = inv?.staff as unknown as Staff | undefined;
  if (!staff || !staff.active || !staff.email) throw new Fail("invite_invalid", 410);
  return { hash, staff };
}

const open: Record<string, (b: Body) => Promise<unknown>> = {
  async invite_info(b) {
    const { staff } = await liveInvite(b.token);
    return { email: staff.email, name: staff.name, existing: !!staff.user_id };
  },
  async invite_accept(b) {
    const password = typeof b.password === "string" ? b.password : "";
    if (password.length < 8 || password.length > 72) throw new Fail("weak_password");
    const { hash, staff } = await liveInvite(b.token);
    const used = ok(await db.from("invites").update({ used_at: new Date().toISOString() })
      .eq("token_hash", hash).is("used_at", null).select("token_hash")) as unknown[];
    if (!used.length) throw new Fail("invite_invalid", 410);
    try {
      if (staff.user_id) {
        ok(await db.auth.admin.updateUserById(staff.user_id, { password }));
      } else {
        // חשבון שמישהו פתח מראש עם המייל הזה, בלי הזמנה, נמחק ולא מקבל גישה
        const stray = ok(await db.rpc("auth_user_by_email", { addr: staff.email }));
        if (stray) ok(await db.auth.admin.deleteUser(stray as string));
        const made = ok(await db.auth.admin.createUser({ email: staff.email!, password, email_confirm: true }));
        ok(await db.from("staff").update({ user_id: made.user!.id }).eq("id", staff.id));
      }
    } catch (e) {
      await db.from("invites").update({ used_at: null }).eq("token_hash", hash);
      // deno-lint-ignore no-explicit-any
      if ((e as any)?.code === "weak_password") throw new Fail("weak_password");
      throw e;
    }
    return { email: staff.email };
  },
};

const admin: Record<string, (b: Body) => Promise<unknown>> = {
  async staff_add(b) {
    if (b.kind !== "editor" && b.kind !== "photographer") throw new Fail("bad_kind");
    const m = ok(await db.from("staff").insert({ ...details(b), kind: b.kind, email: emailOf(b.email) }).select("id").single()) as { id: string };
    return { id: m.id };
  },
  async staff_update(b) {
    const m = await person(b.id);
    const row: Body = details(b);
    // אחרי שנפתח חשבון המייל הוא שם המשתמש, ולכן הוא ננעל
    if (!m.user_id) {
      row.email = emailOf(b.email);
      if (row.email !== m.email) ok(await db.from("invites").delete().eq("staff_id", m.id));
    }
    ok(await db.from("staff").update(row).eq("id", m.id));
    return {};
  },
  async staff_active(b) {
    const m = await person(b.id);
    if (m.is_admin) throw new Fail("forbidden", 403);
    ok(await db.from("staff").update({ active: !!b.active }).eq("id", m.id));
    if (!b.active) {
      ok(await db.from("invites").delete().eq("staff_id", m.id));
      if (m.user_id) ok(await db.auth.admin.deleteUser(m.user_id));
    }
    return {};
  },
  async staff_link(b) {
    const m = await person(b.id);
    if (!m.active || !m.email) throw new Fail("missing_email");
    const t = token();
    ok(await db.from("invites").delete().eq("staff_id", m.id));
    ok(await db.from("invites").insert({ token_hash: await sha(t), staff_id: m.id }));
    return { token: t };
  },
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  try {
    if (req.method !== "POST") throw new Fail("not_found", 404);
    const b = (await req.json().catch(() => null)) as Body | null;
    const action = str(b?.action, 40);
    if (b && Object.hasOwn(open, action)) return json(await open[action](b));
    if (!b || !Object.hasOwn(admin, action)) throw new Fail("not_found", 404);
    await requireAdmin(req);
    return json(await admin[action](b));
  } catch (e) {
    if (e instanceof Fail) return json({ error: e.code }, e.status);
    console.error(e);
    return json({ error: "server_error" }, 500);
  }
});
