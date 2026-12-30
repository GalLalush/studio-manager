-- מערכת לקוחות, עורכים וצלמים: טבלאות, חישובים והרשאות.
-- רק המנהל ניגש לטבלאות. איש צוות מקבל את העבודות שלו דרך my_work ומעדכן דרך my_update,
-- ולכן ספק, חיוב לקוח, רווח ועבודות של אחרים לא מגיעים אליו בשום דרך.

create schema if not exists private;
grant usage on schema private to authenticated, service_role;

create domain public.link as text check (value ~* '^https?://[^\s]+$' and length(value) <= 2000);

-- user_id ריק עד שהאדם פותח את קישור הכניסה וקובע סיסמה
create table public.staff (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid unique references auth.users(id) on delete set null,
  email      text unique check (email = lower(email) and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  name       text not null check (length(btrim(name)) between 1 and 80),
  kind       text not null check (kind in ('editor','photographer')),
  is_admin   boolean not null default false,
  active     boolean not null default true,
  advanced   boolean not null default false,  -- עורך שעושה גם אדוונס ופרימיום
  color      smallint not null default 0 check (color between 0 and 9),
  created_at timestamptz not null default now()
);

create table public.invites (
  token_hash text primary key,
  staff_id   uuid not null references public.staff(id) on delete cascade,
  expires_at timestamptz not null default now() + interval '7 days',
  used_at    timestamptz
);

create table public.suppliers (
  id             uuid primary key default gen_random_uuid(),
  name           text not null unique check (length(btrim(name)) between 1 and 80),
  default_videos integer not null default 5 check (default_videos between 1 and 200),
  only_tens      boolean not null default false,
  one_invoice    boolean not null default false,  -- חשבונית אחת לספק על כל הלקוחות שלו
  created_at     timestamptz not null default now()
);

create table public.settings (
  id       boolean primary key default true check (id),
  vat      numeric(5,2) not null default 18 check (vat between 0 and 100)
);

-- מחיר לסרטון, לפני מע"מ. supplier_id ריק הוא המחירון הרגיל. pack: 5 או 10.
create table public.client_prices (
  id          uuid primary key default gen_random_uuid(),
  supplier_id uuid references public.suppliers(id) on delete cascade,
  pack        smallint not null check (pack in (5,10)),
  style       text not null check (style in ('basic','classic','advanced','premium')),
  price       numeric(10,2) not null check (price >= 0),
  unique nulls not distinct (supplier_id, pack, style)
);
create table public.editor_rates (
  style text primary key check (style in ('basic','classic','advanced','premium')),
  price numeric(10,2) not null check (price >= 0)
);
-- תשלום לצלם לחבילה שלמה מסוג אחד
create table public.photographer_rates (
  pack  smallint not null check (pack in (5,10)),
  style text not null check (style in ('basic','classic','advanced','premium')),
  price numeric(10,2) not null check (price >= 0),
  primary key (pack, style)
);

create table public.clients (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (length(btrim(name)) between 1 and 200),
  joined_on  date,
  phone      text not null default '' check (length(phone) <= 40),
  email      text not null default '' check (length(email) <= 200),
  tax_id     text not null default '' check (length(tax_id) <= 20),
  occupation text not null default '' check (length(occupation) <= 200),
  notes      text not null default '' check (length(notes) <= 5000),
  created_at timestamptz not null default now()
);

create table public.projects (
  id              uuid primary key default gen_random_uuid(),
  client_id       uuid not null references public.clients(id) on delete restrict,
  month           date not null check (extract(day from month) = 1),
  supplier_id     uuid references public.suppliers(id) on delete restrict,
  no_creative     boolean not null default false,
  creative_on     date,
  creative_url    public.link,
  examples_url    public.link,
  videos_total    integer not null default 5 check (videos_total between 1 and 200),
  n_basic         integer not null default 0 check (n_basic >= 0),
  n_classic       integer not null default 0 check (n_classic >= 0),
  n_advanced      integer not null default 0 check (n_advanced >= 0),
  n_premium       integer not null default 0 check (n_premium >= 0),
  photographer_id uuid references public.staff(id) on delete restrict,
  shoot_days      integer not null default 1 check (shoot_days between 1 and 60),
  shoot_on        date,
  shoot_location  text not null default '' check (length(shoot_location) <= 300),
  raw_url         public.link,
  raw_url_2       public.link,
  editor_id       uuid references public.staff(id) on delete restrict,
  deadline        date,
  edited_url      public.link,
  edited_at       timestamptz,
  videos          jsonb not null default '[]',
  links           jsonb not null default '[]',   -- קישורים נוספים של העורך
  editor_notes    text not null default '' check (length(editor_notes) <= 5000),  -- משותף לעורך ולמנהל. notes הוא של המנהל בלבד
  price           numeric(10,2) not null default 0 check (price >= 0),
  price_manual    boolean not null default false,
  vat             numeric(5,2) not null default 18,
  paid            boolean not null default false,
  paid_on         date,
  payment_url     public.link,
  invoice_url     public.link,
  editor_pay          numeric(10,2) check (editor_pay >= 0),
  editor_pay_manual   boolean not null default false,
  editor_paid_on      date,
  photographer_pay        numeric(10,2) check (photographer_pay >= 0),
  photographer_pay_manual boolean not null default false,
  photographer_paid_on    date,
  -- חלוקה לעורכים נוספים. split הוא מה שהמנהל קובע: [{editor_id, n_basic.., which, pay, pay_manual, paid_on}].
  -- split_work הוא מה שכל עורך נוסף ממלא: {editor_id: {edited_url, edited_at, videos, links, notes}}.
  -- לעורך הראשי (editor_id) נשאר תמיד כל מה שלא חולק, ולכן אין כפילויות.
  split           jsonb not null default '[]',
  split_work      jsonb not null default '{}',
  editor_which    text not null default '' check (length(editor_which) <= 500),
  notes           text not null default '' check (length(notes) <= 5000),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint styles_within_total check (n_basic + n_classic + n_advanced + n_premium <= videos_total),
  constraint videos_is_list check (jsonb_typeof(videos) = 'array'),
  constraint links_is_list check (jsonb_typeof(links) = 'array' and jsonb_array_length(links) <= 50),
  constraint split_is_list check (jsonb_typeof(split) = 'array' and jsonb_array_length(split) <= 10),
  constraint split_work_is_object check (jsonb_typeof(split_work) = 'object')
);
create index projects_client on public.projects (client_id);
create index projects_editor on public.projects (editor_id);
create index projects_photographer on public.projects (photographer_id);
create index projects_supplier on public.projects (supplier_id);
create index projects_month on public.projects (month);

-- תיעוד שינויים, למנהל בלבד
create table public.events (
  id         bigint generated always as identity primary key,
  project_id uuid not null references public.projects(id) on delete cascade,
  at         timestamptz not null default now(),
  actor      text not null default '',
  field      text not null,
  old        text,
  new        text
);
create index events_project on public.events (project_id, id);
create index invites_staff on public.invites (staff_id);

-- מי מחובר ----------------------------------------------------------------

create function private.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.staff where user_id = auth.uid() and is_admin and active)
$$;
create function private.is_staff() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.staff where user_id = auth.uid() and active)
$$;

-- חישובים -----------------------------------------------------------------

create function private.client_price(sup uuid, total integer, st text) returns numeric
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select price from public.client_prices where supplier_id = sup and pack = p.k and style = st),
    (select price from public.client_prices where supplier_id is null and pack = p.k and style = st), 0)
  from (select case when total >= 10 then 10 else 5 end as k) p
$$;

create function private.editor_sum(b integer, c integer, a integer, p integer) returns numeric
language sql stable security definer set search_path = '' as $$
  select coalesce(sum(price * case style when 'basic' then b when 'classic' then c when 'advanced' then a else p end), 0)
  from public.editor_rates
$$;

-- רק חבילה של 5 או 10 מסוג אחד. כל השאר נשאר ריק, למילוי ידני.
create function private.photographer_sum(total integer, b integer, c integer, a integer, p integer) returns numeric
language sql stable security definer set search_path = '' as $$
  select price from public.photographer_rates
  where pack = total and total = case style when 'basic' then b when 'classic' then c when 'advanced' then a else p end
$$;

-- כמה סרטונים מסוג מסוים נמצאים אצל העורכים הנוספים
create function private.split_n(split jsonb, st text) returns integer
language sql immutable set search_path = '' as $$
  select coalesce(sum((x ->> ('n_' || st))::integer), 0)::integer from jsonb_array_elements(split) x
$$;

create function private.project_before() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  ins boolean := tg_op = 'INSERT';
  force boolean := coalesce(current_setting('studio.reprice', true), '') = 'on';
  kinds boolean;
  part jsonb; was jsonb; parts jsonb := '[]'; seen uuid[] := '{}'; ed uuid; c integer[]; same boolean; pay numeric;
  rb integer; rc integer; ra integer; rp integer;  -- מה שנשאר לעורך הראשי
  moved boolean;
begin
  new.updated_at := now();
  for part in select * from jsonb_array_elements(new.split) loop
    ed := (part ->> 'editor_id')::uuid;
    c := array[coalesce((part ->> 'n_basic')::integer, 0), coalesce((part ->> 'n_classic')::integer, 0),
               coalesce((part ->> 'n_advanced')::integer, 0), coalesce((part ->> 'n_premium')::integer, 0)];
    if ed is null or 0 > any (c) or c[1] + c[2] + c[3] + c[4] = 0 then raise exception 'split_empty' using errcode = 'P0001'; end if;
    if ed = any (seen) or ed is not distinct from new.editor_id then raise exception 'split_same' using errcode = 'P0001'; end if;
    seen := seen || ed;
    was := null;
    if not ins then select x into was from jsonb_array_elements(old.split) x where x ->> 'editor_id' = ed::text; end if;
    same := was is not null and c = array[(was ->> 'n_basic')::integer, (was ->> 'n_classic')::integer, (was ->> 'n_advanced')::integer, (was ->> 'n_premium')::integer];
    if not same then
      if not exists (select 1 from public.staff where id = ed and kind = 'editor') then raise exception 'not_editor' using errcode = 'P0001'; end if;
      if c[3] + c[4] > 0 and not (select advanced from public.staff where id = ed) then raise exception 'editor_not_advanced' using errcode = 'P0001'; end if;
    end if;
    if coalesce((part ->> 'pay_manual')::boolean, false) then
      pay := (part ->> 'pay')::numeric(10,2);
      if pay is null or pay < 0 then raise exception 'split_pay' using errcode = 'P0001'; end if;
    elsif same and not (was ->> 'pay_manual')::boolean and (not force or part ->> 'paid_on' is not null) then
      pay := (was ->> 'pay')::numeric;
    else
      pay := private.editor_sum(c[1], c[2], c[3], c[4]);
    end if;
    parts := parts || jsonb_build_object('editor_id', ed, 'n_basic', c[1], 'n_classic', c[2], 'n_advanced', c[3], 'n_premium', c[4],
      'which', left(coalesce(part ->> 'which', ''), 500), 'pay', pay, 'pay_manual', coalesce((part ->> 'pay_manual')::boolean, false),
      'paid_on', (part ->> 'paid_on')::date);
  end loop;
  new.split := parts;
  rb := new.n_basic - private.split_n(parts, 'basic');
  rc := new.n_classic - private.split_n(parts, 'classic');
  ra := new.n_advanced - private.split_n(parts, 'advanced');
  rp := new.n_premium - private.split_n(parts, 'premium');
  if least(rb, rc, ra, rp) < 0 and parts <> '[]' then raise exception 'split_too_big' using errcode = 'P0001'; end if;
  if parts <> '[]' and rb + rc + ra + rp + new.videos_total - new.n_basic - new.n_classic - new.n_advanced - new.n_premium < 1 then
    raise exception 'split_all' using errcode = 'P0001';
  end if;
  moved := ins or (rb, rc, ra, rp) is distinct from (old.n_basic - private.split_n(old.split, 'basic'), old.n_classic - private.split_n(old.split, 'classic'),
    old.n_advanced - private.split_n(old.split, 'advanced'), old.n_premium - private.split_n(old.split, 'premium'));

  if new.editor_id is not null and (ins or new.editor_id is distinct from old.editor_id
      or moved) then
    if not exists (select 1 from public.staff where id = new.editor_id and kind = 'editor') then
      raise exception 'not_editor' using errcode = 'P0001';
    end if;
    if ra + rp > 0
       and not (select advanced from public.staff where id = new.editor_id) then
      raise exception 'editor_not_advanced' using errcode = 'P0001';
    end if;
  end if;
  if new.photographer_id is not null and (ins or new.photographer_id is distinct from old.photographer_id)
     and not exists (select 1 from public.staff where id = new.photographer_id and kind = 'photographer') then
    raise exception 'not_photographer' using errcode = 'P0001';
  end if;
  if jsonb_array_length(new.videos) > new.videos_total then
    raise exception 'too_many_videos' using errcode = 'P0001';
  end if;

  -- דדליין: שבוע מיום הצילום, אלא אם נקבע אחר באותה שמירה
  if ins then
    new.deadline := coalesce(new.deadline, new.shoot_on + 7);
    select vat into new.vat from public.settings;
    new.vat := coalesce(new.vat, 18);
  elsif new.shoot_on is distinct from old.shoot_on and new.deadline is not distinct from old.deadline then
    new.deadline := new.shoot_on + 7;
  end if;

  if new.paid and new.paid_on is null then new.paid_on := (now() at time zone 'Asia/Jerusalem')::date; end if;
  if not new.paid then new.paid_on := null; end if;

  -- סכומים מחושבים כשהנתונים משתנים. שינוי במחירון לא נוגע לבדו בפרויקטים קיימים.
  kinds := ins or force or (new.videos_total, new.n_basic, new.n_classic, new.n_advanced, new.n_premium)
    is distinct from (old.videos_total, old.n_basic, old.n_classic, old.n_advanced, old.n_premium);
  if not new.price_manual and (kinds or new.supplier_id is distinct from old.supplier_id or old.price_manual) then
    new.price := new.n_basic * private.client_price(new.supplier_id, new.videos_total, 'basic')
      + new.n_classic * private.client_price(new.supplier_id, new.videos_total, 'classic')
      + new.n_advanced * private.client_price(new.supplier_id, new.videos_total, 'advanced')
      + new.n_premium * private.client_price(new.supplier_id, new.videos_total, 'premium');
  end if;
  if not new.editor_pay_manual and (kinds or moved or old.editor_pay_manual) then
    new.editor_pay := private.editor_sum(rb, rc, ra, rp);
  end if;
  if not new.photographer_pay_manual and (kinds or old.photographer_pay_manual) then
    new.photographer_pay := private.photographer_sum(new.videos_total, new.n_basic, new.n_classic, new.n_advanced, new.n_premium);
  end if;
  return new;
end $$;
create trigger project_before before insert or update on public.projects
  for each row execute function private.project_before();

create function private.project_log() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  who text := coalesce((select name from public.staff where user_id = auth.uid()), '');
  o jsonb := case when tg_op = 'UPDATE' then to_jsonb(old) end;
  n jsonb := to_jsonb(new);
begin
  if tg_op = 'INSERT' then
    insert into public.events (project_id, actor, field) values (new.id, who, 'created');
  else
    insert into public.events (project_id, actor, field, old, new)
    select new.id, who, key, o ->> key, value #>> '{}' from jsonb_each(n)
    where key not in ('id','updated_at','created_at','notes','price_manual','editor_pay_manual','photographer_pay_manual')
      and value is distinct from o -> key;
  end if;
  return null;
end $$;
create trigger project_log after insert or update on public.projects
  for each row execute function private.project_log();

-- סנכרון חי: רק הודעה ריקה ש"משהו השתנה". כל דפדפן טוען מחדש את מה שמותר לו.
create function private.ping() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  begin perform realtime.send('{}'::jsonb, 'changed', 'studio', true);
  exception when others then null; end;
  return null;
end $$;
create trigger ping after insert or update or delete on public.projects for each statement execute function private.ping();
create trigger ping after insert or update or delete on public.clients  for each statement execute function private.ping();
create trigger ping after insert or update or delete on public.staff    for each statement execute function private.ping();
create policy studio_listen on realtime.messages for select to authenticated
  using (realtime.topic() = 'studio' and (select private.is_staff()));

-- מה שאיש צוות רואה --------------------------------------------------------

create function public.my_work() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare me public.staff; rows jsonb; more jsonb;
begin
  select * into me from public.staff where user_id = auth.uid() and active;
  if not found then return null; end if;
  if me.kind = 'editor' then
    select jsonb_agg(jsonb_build_object(
      'id', p.id, 'month', p.month, 'client_name', c.name, 'occupation', c.occupation,
      'videos_total', p.videos_total - private.split_n(p.split, 'basic') - private.split_n(p.split, 'classic') - private.split_n(p.split, 'advanced') - private.split_n(p.split, 'premium'),
      'n_basic', p.n_basic - private.split_n(p.split, 'basic'), 'n_classic', p.n_classic - private.split_n(p.split, 'classic'),
      'n_advanced', p.n_advanced - private.split_n(p.split, 'advanced'), 'n_premium', p.n_premium - private.split_n(p.split, 'premium'),
      'which', p.editor_which, 'deadline', p.deadline,
      'creative_url', p.creative_url, 'examples_url', p.examples_url, 'raw_url', p.raw_url,
      'raw_url_2', p.raw_url_2, 'edited_url', p.edited_url, 'edited_at', p.edited_at,
      'videos', p.videos, 'links', p.links, 'editor_notes', p.editor_notes, 'pay', p.editor_pay, 'pay_on', p.editor_paid_on)) into rows
    from public.projects p join public.clients c on c.id = p.client_id where p.editor_id = me.id;
    -- החלק של מי שהוא עורך נוסף בפרויקט: רק הסרטונים, הקישורים והתשלום שלו
    select jsonb_agg(jsonb_build_object(
      'id', p.id, 'month', p.month, 'client_name', c.name, 'occupation', c.occupation,
      'videos_total', (s ->> 'n_basic')::integer + (s ->> 'n_classic')::integer + (s ->> 'n_advanced')::integer + (s ->> 'n_premium')::integer,
      'n_basic', s -> 'n_basic', 'n_classic', s -> 'n_classic', 'n_advanced', s -> 'n_advanced', 'n_premium', s -> 'n_premium',
      'which', s -> 'which', 'deadline', p.deadline,
      'creative_url', p.creative_url, 'examples_url', p.examples_url, 'raw_url', p.raw_url, 'raw_url_2', p.raw_url_2,
      'edited_url', w -> 'edited_url', 'edited_at', w -> 'edited_at', 'videos', coalesce(w -> 'videos', '[]'),
      'links', coalesce(w -> 'links', '[]'), 'editor_notes', coalesce(w ->> 'notes', ''), 'pay', s -> 'pay', 'pay_on', s -> 'paid_on')) into more
    from public.projects p join public.clients c on c.id = p.client_id
      cross join lateral jsonb_array_elements(p.split) s
      cross join lateral (select p.split_work -> me.id::text) x(w)
    where s ->> 'editor_id' = me.id::text;
    rows := coalesce(rows, '[]') || coalesce(more, '[]');
  else
    select jsonb_agg(jsonb_build_object(
      'id', p.id, 'month', p.month, 'client_name', c.name, 'phone', c.phone, 'occupation', c.occupation,
      'videos_total', p.videos_total, 'n_basic', p.n_basic, 'n_classic', p.n_classic,
      'n_advanced', p.n_advanced, 'n_premium', p.n_premium, 'creative_url', p.creative_url,
      'examples_url', p.examples_url, 'shoot_on', p.shoot_on, 'shoot_days', p.shoot_days,
      'shoot_location', p.shoot_location, 'raw_url', p.raw_url, 'raw_url_2', p.raw_url_2,
      'pay', p.photographer_pay, 'pay_on', p.photographer_paid_on)) into rows
    from public.projects p join public.clients c on c.id = p.client_id where p.photographer_id = me.id;
  end if;
  return jsonb_build_object('id', me.id, 'name', me.name, 'email', me.email, 'kind', me.kind,
    'is_admin', me.is_admin, 'color', me.color, 'work', coalesce(rows, '[]'::jsonb));
end $$;

-- עורך: כל הקישורים, הערות, רשימת סרטונים וסיום. צלם: חומרים ומיקום. כל שדה אחר נדחה.
create function public.my_update(project uuid, patch jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare me public.staff; allowed text[]; v jsonb; list jsonb := '[]'; more jsonb := '[]'; mine jsonb := '{}';
begin
  select * into me from public.staff where user_id = auth.uid() and active;
  if not found then raise exception 'forbidden' using errcode = '42501'; end if;
  allowed := case me.kind when 'editor' then array['creative_url','examples_url','raw_url','raw_url_2','edited_url','videos','links','editor_notes','done'] else array['raw_url','raw_url_2','shoot_location'] end;
  if jsonb_typeof(patch) <> 'object' or exists (select 1 from jsonb_object_keys(patch) k where k <> all (allowed)) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if me.kind = 'editor' then
    if patch ? 'videos' then
      if jsonb_typeof(patch -> 'videos') <> 'array' then raise exception 'bad_videos'; end if;
      for v in select * from jsonb_array_elements(patch -> 'videos') loop
        if coalesce(v ->> 'style', '') not in ('','basic','classic','advanced','premium') then raise exception 'bad_videos'; end if;
        list := list || jsonb_build_object('title', left(coalesce(v ->> 'title', ''), 200),
          'style', coalesce(v ->> 'style', ''), 'url', (v ->> 'url')::public.link);
      end loop;
    end if;
    if patch ? 'links' then
      if jsonb_typeof(patch -> 'links') <> 'array' then raise exception 'bad_links'; end if;
      for v in select * from jsonb_array_elements(patch -> 'links') loop
        if v ->> 'url' is null then raise exception 'bad_links'; end if;
        more := more || jsonb_build_object('title', left(coalesce(v ->> 'title', ''), 200), 'url', (v ->> 'url')::public.link);
      end loop;
    end if;
    update public.projects p set
      creative_url = case when patch ? 'creative_url' then (patch ->> 'creative_url')::public.link else p.creative_url end,
      examples_url = case when patch ? 'examples_url' then (patch ->> 'examples_url')::public.link else p.examples_url end,
      raw_url    = case when patch ? 'raw_url' then (patch ->> 'raw_url')::public.link else p.raw_url end,
      raw_url_2  = case when patch ? 'raw_url_2' then (patch ->> 'raw_url_2')::public.link else p.raw_url_2 end,
      links      = case when patch ? 'links' then more else p.links end,
      editor_notes = case when patch ? 'editor_notes' then left(coalesce(patch ->> 'editor_notes', ''), 5000) else p.editor_notes end,
      edited_url = case when patch ? 'edited_url' then (patch ->> 'edited_url')::public.link else p.edited_url end,
      videos     = case when patch ? 'videos' then list else p.videos end,
      edited_at  = case when not patch ? 'done' then p.edited_at
                        when (patch ->> 'done')::boolean then coalesce(p.edited_at, now()) end
    where p.id = project and p.editor_id = me.id;
    if not found then
      -- עורך נוסף: החומרים משותפים לכולם, וכל השאר נשמר רק בחלק שלו
      if jsonb_array_length(list) > 200 or jsonb_array_length(more) > 50 then raise exception 'too_many_videos' using errcode = 'P0001'; end if;
      if patch ? 'edited_url' then mine := mine || jsonb_build_object('edited_url', (patch ->> 'edited_url')::public.link); end if;
      if patch ? 'videos' then mine := mine || jsonb_build_object('videos', list); end if;
      if patch ? 'links' then mine := mine || jsonb_build_object('links', more); end if;
      if patch ? 'editor_notes' then mine := mine || jsonb_build_object('notes', left(coalesce(patch ->> 'editor_notes', ''), 5000)); end if;
      update public.projects p set
        creative_url = case when patch ? 'creative_url' then (patch ->> 'creative_url')::public.link else p.creative_url end,
        examples_url = case when patch ? 'examples_url' then (patch ->> 'examples_url')::public.link else p.examples_url end,
        raw_url    = case when patch ? 'raw_url' then (patch ->> 'raw_url')::public.link else p.raw_url end,
        raw_url_2  = case when patch ? 'raw_url_2' then (patch ->> 'raw_url_2')::public.link else p.raw_url_2 end,
        split_work = p.split_work || jsonb_build_object(me.id::text, coalesce(p.split_work -> me.id::text, '{}') || mine
          || case when not patch ? 'done' then '{}'::jsonb
                  when (patch ->> 'done')::boolean then jsonb_build_object('edited_at', coalesce((p.split_work -> me.id::text ->> 'edited_at')::timestamptz, now()))
                  else '{"edited_at": null}'::jsonb end)
      where p.id = project and p.split @> jsonb_build_array(jsonb_build_object('editor_id', me.id));
    end if;
  else
    update public.projects p set
      raw_url   = case when patch ? 'raw_url' then (patch ->> 'raw_url')::public.link else p.raw_url end,
      raw_url_2 = case when patch ? 'raw_url_2' then (patch ->> 'raw_url_2')::public.link else p.raw_url_2 end,
      shoot_location = case when patch ? 'shoot_location' then left(coalesce(patch ->> 'shoot_location', ''), 300) else p.shoot_location end
    where p.id = project and p.photographer_id = me.id;
  end if;
  if not found then raise exception 'forbidden' using errcode = '42501'; end if;
end $$;

-- מחיל את המחירון הנוכחי על מה שעוד לא שולם
create function public.reprice_open() returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  if not private.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  perform set_config('studio.reprice', 'on', true);
  update public.projects p set
    vat = (select s.vat from public.settings s),
    -- מה שכבר שולם לצוות נשאר כמו שהוא
    editor_pay_manual = p.editor_pay_manual or p.editor_paid_on is not null,
    photographer_pay_manual = p.photographer_pay_manual or p.photographer_paid_on is not null
  where not p.paid;
  get diagnostics n = row_count;
  perform set_config('studio.reprice', '', true);
  return n;
end $$;

create function public.auth_user_by_email(addr text) returns uuid
language sql stable security definer set search_path = '' as $$
  select id from auth.users where lower(email) = lower(addr) limit 1
$$;

revoke all on all functions in schema private from public, anon, authenticated;
grant execute on function private.is_admin(), private.is_staff() to authenticated;
revoke all on function public.my_work(), public.my_update(uuid, jsonb), public.reprice_open(), public.auth_user_by_email(text)
  from public, anon, authenticated;
grant execute on function public.my_work(), public.my_update(uuid, jsonb), public.reprice_open() to authenticated;
grant execute on function public.auth_user_by_email(text) to service_role;

-- הרשאות: המנהל בלבד -------------------------------------------------------

do $$
declare t text;
begin
  foreach t in array array['staff','invites','suppliers','settings','client_prices','editor_rates','photographer_rates','clients','projects','events'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant all on public.%I to service_role', t);
    if t <> 'invites' then
      execute format('grant select on public.%I to authenticated', t);
      execute format('create policy admin_read on public.%I for select to authenticated using ((select private.is_admin()))', t);
    end if;
  end loop;
  foreach t in array array['suppliers','settings','client_prices','editor_rates','photographer_rates','clients','projects'] loop
    execute format('grant insert, update, delete on public.%I to authenticated', t);
    execute format('create policy admin_insert on public.%I for insert to authenticated with check ((select private.is_admin()))', t);
    execute format('create policy admin_update on public.%I for update to authenticated using ((select private.is_admin())) with check ((select private.is_admin()))', t);
    execute format('create policy admin_delete on public.%I for delete to authenticated using ((select private.is_admin()))', t);
  end loop;
end $$;
