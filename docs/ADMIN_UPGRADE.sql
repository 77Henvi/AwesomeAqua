-- docs/ADMIN_UPGRADE.sql
-- อัปเกรดฐานข้อมูลสำหรับหน้า admin: ปิดช่องให้คนนอกเห็นข้อมูล + ฟังก์ชันขาย/ยกเลิก/ปรับสต็อก
--
-- วิธีใช้: Supabase > SQL Editor > วางทั้งไฟล์ > Run (รันซ้ำได้ ไม่พัง)
-- ทั้งไฟล์อยู่ใน transaction เดียว ถ้าขั้นไหนผิดพลาดจะย้อนกลับทั้งหมด ไม่มีอะไรเปลี่ยน
-- ต้องรันก่อนขึ้นโค้ด admin เวอร์ชันใหม่ เพราะปุ่มขาย ยกเลิกออเดอร์ และปรับสต็อกเรียกฟังก์ชันในนี้

begin;

-- ════════ 0) กันล็อกตัวเองออก: ต้องมี owner ที่ล็อกอินได้จริงอย่างน้อย 1 คน ════════
do $$
begin
  if not exists (
    select 1 from public.admins a join auth.users u on u.id::text = a.user_id::text
    where a.role::text = 'owner'
  ) then
    raise exception 'ตาราง admins ไม่มี owner ที่ล็อกอินได้ หยุดไว้ก่อน ไม่งั้นจะเข้าหลังบ้านไม่ได้';
  end if;
end $$;

-- ════════ 1) แอดมินตัวจริงเท่านั้น (เดิมเช็คแค่ว่า "ล็อกอินแล้ว") ════════
create or replace function public.is_shop_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.admins where user_id::text = auth.uid()::text)
$$;
revoke all on function public.is_shop_admin() from public, anon;
grant execute on function public.is_shop_admin() to authenticated, service_role;

do $$
declare t text;
begin
  foreach t in array array['fish','finance','orders','shipments','customers','price_history',
                           'ads','admins','restock_alerts','messenger_sessions'] loop
    continue when not exists (
      select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relname = t and c.relkind in ('r', 'p'));

    execute format('drop policy if exists "shop admins full access" on public.%I', t);
    execute format('drop policy if exists "only shop admins" on public.%I', t);
    execute format('create policy "shop admins full access" on public.%I
                    for all to authenticated using (public.is_shop_admin()) with check (public.is_shop_admin())', t);
    -- restrictive = บังคับซ้อนทับ policy เดิมทุกข้อ บัญชีที่ไม่ได้อยู่ในตาราง admins จะไม่เห็นอะไรเลย
    execute format('create policy "only shop admins" on public.%I
                    as restrictive for all to authenticated using (public.is_shop_admin()) with check (public.is_shop_admin())', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke insert, update, delete, truncate on public.%I from anon, public', t);
  end loop;
end $$;

drop policy if exists "visitors read fish on sale" on public.fish;
create policy "visitors read fish on sale" on public.fish
  for select to anon using (coalesce(is_archived, false) = false);
drop policy if exists "visitors read active ads" on public.ads;
create policy "visitors read active ads" on public.ads
  for select to anon using (active);

-- ════════ 2) ซ่อนต้นทุน: คนนอกอ่านได้เฉพาะคอลัมน์ที่หน้าร้านใช้อยู่แล้ว ════════
revoke select on public.fish from anon, public;
do $$
declare cols text;
begin
  select string_agg(quote_ident(c.column_name), ', ') into cols
  from information_schema.columns c
  where c.table_schema = 'public' and c.table_name = 'fish'
    and c.column_name not in ('cost', 'sale_price')
    and (c.column_name in ('id', 'is_archived') or exists (
      select 1 from information_schema.columns v
      where v.table_schema = 'public' and v.table_name = 'fish_public' and v.column_name = c.column_name));
  execute format('grant select (%s) on public.fish to anon', cols);
end $$;

-- ฟังก์ชันหัก/เติมสต็อกเดิม: คนนอกเรียกตรงไม่ได้
do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname in ('record_fish_sale', 'record_fish_restock') loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
end $$;

-- ════════ 3) คอลัมน์และตารางใหม่ ════════
alter table public.orders add column if not exists stock_returned boolean not null default false;

alter table public.shipments
  add column if not exists order_id          uuid,
  add column if not exists recipient_phone   text,
  add column if not exists recipient_address text,
  add column if not exists tracking_number   text;
-- พัสดุที่เพิ่มเองไม่ได้ผูกกับรายการขาย
alter table public.shipments alter column finance_id drop not null;
alter table public.shipments alter column fish_id    drop not null;

create table if not exists public.stock_adjustments (
  id         uuid primary key default gen_random_uuid(),
  fish_id    uuid references public.fish(id) on delete set null,
  fish_name  text not null,
  delta      integer not null,
  reason     text not null,
  note       text,
  unit_cost  numeric not null default 0,
  created_at timestamptz not null default now()
);
alter table public.stock_adjustments enable row level security;
drop policy if exists "shop admins full access" on public.stock_adjustments;
create policy "shop admins full access" on public.stock_adjustments
  for all to authenticated using (public.is_shop_admin()) with check (public.is_shop_admin());
revoke all on public.stock_adjustments from anon, public;
grant select, insert, update, delete on public.stock_adjustments to authenticated, service_role;

-- ════════ 4) ฟังก์ชันที่หน้า admin เรียก (รันด้วยสิทธิ์ผู้เรียก จึงผ่านกฎข้อ 1 เสมอ) ════════

-- จำนวนตัวจากชื่อรายการ กติกาเดียวกับ extractSaleQty ใน scripts/shared/calc.js
create or replace function public.shop_sale_qty(p_name text) returns integer
language sql immutable set search_path = '' as $$
  select coalesce((regexp_match(p_name, 'x(\d+)\s*ตัว'))[1]::int, 1)
$$;

-- ขาย 1 บิล หลายตัวได้: หักสต็อก + รายรับ + พัสดุ สำเร็จพร้อมกันหมดหรือไม่เกิดเลย
-- p_items: [{fish_id, qty, amount, name}]  p_shipping: คอลัมน์ของ shipments หรือ null
create or replace function public.record_fish_bill(p_items jsonb, p_date text, p_shipping jsonb default null)
returns jsonb language plpgsql set search_path = '' as $$
declare
  it jsonb; fin_id text; left_stock integer; result jsonb := '[]';
  group_id text := coalesce(p_shipping->>'shipment_group_id', gen_random_uuid()::text);
begin
  if jsonb_array_length(coalesce(p_items, '[]')) = 0 then raise exception 'EMPTY_BILL'; end if;

  for it in select value from jsonb_array_elements(p_items) order by value->>'fish_id' loop
    if (it->>'qty')::int <= 0 or (it->>'amount')::numeric < 0 then raise exception 'BAD_AMOUNT'; end if;

    update public.fish set stock = stock - (it->>'qty')::int
      where id::text = it->>'fish_id' and stock >= (it->>'qty')::int
      returning stock into left_stock;
    if not found then
      if exists (select 1 from public.fish where id::text = it->>'fish_id')
        then raise exception 'INSUFFICIENT_STOCK: %', it->>'name';
        else raise exception 'FISH_NOT_FOUND';
      end if;
    end if;

    insert into public.finance (type, name, amount, date, fish_id)
      select r.type, r.name, r.amount, r.date, r.fish_id
      from jsonb_populate_record(null::public.finance, it || jsonb_build_object('type', 'income', 'date', p_date)) r
      returning id::text into fin_id;

    if p_shipping is not null then
      insert into public.shipments (finance_id, fish_id, fish_name, customer_name, shipping_method, shipping_cost,
                                    shipping_date, shipment_group_id, recipient_phone, recipient_address)
        select r.finance_id, r.fish_id, r.fish_name, r.customer_name, r.shipping_method, r.shipping_cost,
               r.shipping_date, r.shipment_group_id, r.recipient_phone, r.recipient_address
        from jsonb_populate_record(null::public.shipments, p_shipping || jsonb_build_object(
          'finance_id', fin_id, 'fish_id', it->>'fish_id', 'shipment_group_id', group_id,
          'fish_name', regexp_replace(it->>'name', '^ขายปลา:\s*', ''))) r;
    end if;

    result := result || jsonb_build_object('fish_id', it->>'fish_id', 'stock', left_stock);
  end loop;
  return result;
end $$;

-- เปลี่ยนสถานะออเดอร์: ยกเลิก = คืนสต็อก, เปิดใหม่ = หักสต็อกอีกครั้ง
-- ถ้าฐานข้อมูลมี trigger ที่ปรับสต็อกให้อยู่แล้ว (สต็อกเปลี่ยนตอน update) จะไม่ปรับซ้ำ
create or replace function public.set_order_status(p_order_id text, p_status text, p_reason text default null)
returns void language plpgsql set search_path = '' as $$
declare
  o public.orders; need jsonb; old_stock jsonb; handled boolean; r record;
begin
  if p_status not in ('pending', 'paid', 'cancelled') then raise exception 'BAD_STATUS'; end if;
  select * into o from public.orders where id::text = p_order_id for update;
  if not found then raise exception 'ORDER_NOT_FOUND'; end if;
  if o.status::text = p_status then return; end if;

  select coalesce(jsonb_object_agg(x.fish_id, x.q), '{}') into need from (
    select fi.fish_id::text as fish_id, sum(public.shop_sale_qty(fi.name)) as q
    from public.finance fi
    where fi.order_id::text = p_order_id and fi.type = 'income' and fi.fish_id is not null
    group by 1) x;
  perform 1 from public.fish f where need ? f.id::text order by f.id for update;
  select coalesce(jsonb_object_agg(f.id::text, f.stock), '{}') into old_stock
    from public.fish f where need ? f.id::text;

  update public.orders x set (status, lost_reason, stock_returned) = (
      select n.status, n.lost_reason, p_status = 'cancelled' and (o.status::text <> 'cancelled' or o.stock_returned)
      from jsonb_populate_record(null::public.orders, jsonb_build_object(
        'status', p_status, 'lost_reason', case when p_status = 'cancelled' then p_reason end)) n)
    where x.id = o.id;

  handled := exists (select 1 from public.fish f
                     where need ? f.id::text and (old_stock->>f.id::text)::int is distinct from f.stock);
  if handled then return; end if;

  if p_status = 'cancelled' then
    update public.fish f set stock = f.stock + (need->>f.id::text)::int where need ? f.id::text;
  elsif o.status::text = 'cancelled' and o.stock_returned then
    for r in select key, value::int as q from jsonb_each_text(need) order by key loop
      update public.fish set stock = stock - r.q where id::text = r.key and stock >= r.q;
      if not found then raise exception 'INSUFFICIENT_STOCK'; end if;
    end loop;
  end if;
end $$;

-- ลบรายการเงิน ถ้าเป็นรายการขายปลา: คืนสต็อก และเอาพัสดุที่ยังไม่ส่งออก
create or replace function public.delete_finance_entry(p_id text)
returns integer language plpgsql set search_path = '' as $$
declare fi public.finance; old_stock integer; qty integer := 0;
begin
  select * into fi from public.finance where id::text = p_id for update;
  if not found then return 0; end if;
  if fi.order_id is not null then raise exception 'LINKED_TO_ORDER'; end if;

  if fi.type = 'income' and fi.fish_id is not null and fi.name like 'ขายปลา:%' then
    select stock into old_stock from public.fish where id = fi.fish_id for update;
    if found then qty := public.shop_sale_qty(fi.name); end if;
  end if;

  delete from public.shipments where finance_id = fi.id and status::text <> 'shipped';
  update public.shipments set finance_id = null where finance_id = fi.id;
  delete from public.finance where id = fi.id;
  if qty > 0 then
    update public.fish set stock = stock + qty where id = fi.fish_id and stock = old_stock;
  end if;
  return qty;
end $$;

-- ปรับสต็อก (ปลาตาย นับผิด ฯลฯ) พร้อมเก็บเหตุผล คืนค่าสต็อกใหม่
create or replace function public.adjust_fish_stock(p_fish_id text, p_delta integer, p_reason text, p_note text default null)
returns integer language plpgsql set search_path = '' as $$
declare f public.fish;
begin
  if coalesce(p_delta, 0) = 0 or coalesce(p_reason, '') = '' then raise exception 'BAD_AMOUNT'; end if;
  select * into f from public.fish where id::text = p_fish_id for update;
  if not found then raise exception 'FISH_NOT_FOUND'; end if;
  if f.stock + p_delta < 0 then raise exception 'INSUFFICIENT_STOCK'; end if;

  update public.fish set stock = f.stock + p_delta where id = f.id;
  insert into public.stock_adjustments (fish_id, fish_name, delta, reason, note, unit_cost)
    values (f.id, f.name_th, p_delta, p_reason, nullif(trim(p_note), ''), coalesce(f.cost, 0));
  return f.stock + p_delta;
end $$;

do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname in
             ('shop_sale_qty', 'record_fish_bill', 'set_order_status', 'delete_finance_entry', 'adjust_fish_stock') loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
end $$;

-- ════════ 5) ตรวจตัวเองก่อนบันทึก: หน้าร้านต้องยังอ่านได้ และต้นทุนต้องอ่านไม่ได้ ════════
do $$
declare n integer;
begin
  set local role anon;
  select count(*) into n from public.fish_public;
  if n = 0 then raise exception 'หน้าร้านอ่านปลาไม่ได้ ยกเลิกทั้งหมด'; end if;
  begin
    perform cost from public.fish limit 1;
    raise exception 'ต้นทุนยังรั่วอยู่ ยกเลิกทั้งหมด';
  exception when insufficient_privilege then null;
  end;
  reset role;
end $$;

notify pgrst, 'reload schema';
commit;

-- ════════ 6) ผลลัพธ์: บัญชีที่ล็อกอินได้แต่ไม่ใช่แอดมิน ════════
-- ถ้ามีรายชื่อที่ไม่รู้จัก แปลว่ามีคนนอกสมัครไว้ ลบได้ที่ Authentication > Users
select u.email, u.created_at, u.last_sign_in_at
from auth.users u
where not exists (select 1 from public.admins a where a.user_id::text = u.id::text)
order by u.created_at desc;
