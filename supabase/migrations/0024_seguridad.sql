-- ============================================================================
-- 0024 — Reglas que hasta ahora solo cumplía la app.
--        Todo o nada: si algún dato guardado no cumple, no cambia nada y el
--        error dice qué regla falló. Se puede correr más de una vez.
-- ============================================================================
begin;

-- 1. Fotos de perfil: la URL pública sigue funcionando (el bucket es público);
--    lo que se cierra es listar las carpetas de todas las personas.
drop policy if exists avatars_public_read on storage.objects;
drop policy if exists avatars_select_own on storage.objects;
create policy avatars_select_own on storage.objects
  for select to authenticated using (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );
update storage.buckets
   set file_size_limit = 1048576, allowed_mime_types = array['image/jpeg']
 where id = 'avatars';

-- 2. Una fila propia solo cuelga de una meta, hábito u horario propios. Si no,
--    quien conozca el id ajeno ocupa su lugar en los índices únicos
--    (sesión del día, tarea del día, hábito marcado) y a su dueño no se le crea.
--    Restrictivas: se suman a las políticas *_all_own, no las reemplazan.
do $$
declare
  t text;
begin
  foreach t in array array['milestones','goal_schedule','sessions','tasks','events','habits','notes','goal_coach_messages'] loop
    execute format('drop policy if exists own_goal_ins on public.%I', t);
    execute format('drop policy if exists own_goal_upd on public.%I', t);
    execute format('create policy own_goal_ins on public.%I as restrictive for insert with check (
      goal_id is null or exists (select 1 from public.goals g where g.id = goal_id and g.user_id = (select auth.uid())))', t);
    execute format('create policy own_goal_upd on public.%I as restrictive for update with check (
      goal_id is null or exists (select 1 from public.goals g where g.id = goal_id and g.user_id = (select auth.uid())))', t);
  end loop;
  foreach t in array array['habit_checks','habit_day_overrides','habit_skips'] loop
    execute format('drop policy if exists own_habit_ins on public.%I', t);
    execute format('drop policy if exists own_habit_upd on public.%I', t);
    execute format('create policy own_habit_ins on public.%I as restrictive for insert with check (
      exists (select 1 from public.habits h where h.id = habit_id and h.user_id = (select auth.uid())))', t);
    execute format('create policy own_habit_upd on public.%I as restrictive for update with check (
      exists (select 1 from public.habits h where h.id = habit_id and h.user_id = (select auth.uid())))', t);
  end loop;
end $$;

drop policy if exists own_schedule_ins on public.sessions;
create policy own_schedule_ins on public.sessions as restrictive for insert with check (
  schedule_id is null
  or exists (select 1 from public.goal_schedule b where b.id = schedule_id and b.user_id = (select auth.uid()))
);
drop policy if exists own_schedule_upd on public.sessions;
create policy own_schedule_upd on public.sessions as restrictive for update with check (
  schedule_id is null
  or exists (select 1 from public.goal_schedule b where b.id = schedule_id and b.user_id = (select auth.uid()))
);

-- 3. Un solo cronómetro. Primero se ordenan las filas que ya no cumplen, sin
--    cambiar el tiempo que muestran.
update public.sessions
   set paused_total_seconds = paused_total_seconds
         + case when ended_at > paused_at then floor(extract(epoch from ended_at - paused_at))::int else 0 end,
       paused_at = null
 where paused_at is not null and status <> 'running';

update public.sessions s
   set paused_at = now()
 where s.status = 'running' and s.paused_at is null
   and exists (
     select 1 from public.sessions o
      where o.user_id = s.user_id and o.status = 'running' and o.paused_at is null
        and (coalesce(o.started_at, o.created_at), o.id) > (coalesce(s.started_at, s.created_at), s.id)
   );

alter table public.sessions drop constraint if exists sessions_pause_needs_running_check;
alter table public.sessions
  add constraint sessions_pause_needs_running_check
  check (paused_at is null or status = 'running');

create unique index if not exists sessions_one_running_uniq
  on public.sessions (user_id) where status = 'running' and paused_at is null;

-- 4. Tamaños: muy por encima de lo que se escribe a mano; frenan el abuso.
alter table public.notes drop constraint if exists notes_size_check;
alter table public.notes add constraint notes_size_check check (
  char_length(coalesce(title, '')) <= 1000 and char_length(body) <= 100000
  and coalesce(octet_length(items::text), 0) <= 400000
);
alter table public.goals drop constraint if exists goals_size_check;
alter table public.goals add constraint goals_size_check check (
  char_length(coalesce(why, '')) <= 5000 and char_length(coalesce(success_criteria, '')) <= 5000
  and coalesce(octet_length(ai_plan::text), 0) <= 200000
  and coalesce(octet_length(ai_answers::text), 0) <= 200000
);
alter table public.events drop constraint if exists events_size_check;
alter table public.events add constraint events_size_check check (char_length(coalesce(notes, '')) <= 10000);
alter table public.habits drop constraint if exists habits_size_check;
alter table public.habits add constraint habits_size_check check (
  char_length(title) <= 500 and coalesce(array_length(times, 1), 0) <= 50
);
alter table public.sessions drop constraint if exists sessions_size_check;
alter table public.sessions add constraint sessions_size_check check (char_length(coalesce(accomplishment, '')) <= 2000);
alter table public.goal_coach_messages drop constraint if exists goal_coach_messages_size_check;
alter table public.goal_coach_messages
  add constraint goal_coach_messages_size_check check (coalesce(octet_length(proposal::text), 0) <= 200000);
alter table public.push_subscriptions drop constraint if exists push_subscriptions_size_check;
alter table public.push_subscriptions add constraint push_subscriptions_size_check check (
  char_length(endpoint) <= 2000 and char_length(p256dh) <= 200 and char_length(auth) <= 100
);

-- 5. Tope de IA de toda la app por día. No depende de la cuenta: borrarla y
--    volver a crearla no lo reinicia. Sin políticas: solo lo tocan las funciones.
create table if not exists public.ai_usage_total (
  day   date primary key,
  used  integer not null default 0 check (used >= 0)
);
alter table public.ai_usage_total enable row level security;

create or replace function public.ai_quota_take(p_limit integer)
returns uuid
language plpgsql
security definer set search_path = public
as $$
declare
  v_day date := (now() at time zone 'utc')::date;
  v_ok boolean;
  v_charge uuid;
begin
  if auth.uid() is null then
    raise exception 'No autenticado';
  end if;
  if p_limit is null or p_limit < 1 then
    return null;
  end if;

  -- El límite llega del cliente de la función: nunca pasa de 100 por persona.
  insert into public.ai_usage as u (user_id, day, used)
  values (auth.uid(), v_day, 1)
  on conflict (user_id, day) do update
    set used = u.used + 1
    where u.used < least(p_limit, 100)
  returning true into v_ok;
  if v_ok is null then
    return null;
  end if;

  insert into public.ai_usage_total as g (day, used)
  values (v_day, 1)
  on conflict (day) do update
    set used = g.used + 1
    where g.used < 500
  returning true into v_ok;
  if v_ok is null then
    update public.ai_usage set used = used - 1 where user_id = auth.uid() and day = v_day;
    return null;
  end if;

  -- Los comprobantes viejos ya no se pueden devolver: se limpian.
  delete from public.ai_quota_charges
   where user_id = auth.uid() and created_at < now() - interval '2 days';
  insert into public.ai_quota_charges (user_id, day)
  values (auth.uid(), v_day)
  returning id into v_charge;
  return v_charge;
end;
$$;

-- El tope de 10 devoluciones se comprueba en la misma escritura que las cuenta:
-- varias a la vez no lo pasan.
create or replace function public.ai_quota_refund(p_charge uuid)
returns void
language plpgsql
security definer set search_path = public
as $$
declare
  v_day date;
begin
  if auth.uid() is null then
    raise exception 'No autenticado';
  end if;
  update public.ai_quota_charges
     set refunded = true
   where id = p_charge
     and user_id = auth.uid()
     and not refunded
     and created_at > now() - interval '10 minutes'
  returning day into v_day;
  if v_day is null then
    return;
  end if;
  update public.ai_usage
     set used = used - 1,
         refunded = refunded + 1
   where user_id = auth.uid() and day = v_day and used > 0 and refunded < 10;
  if found then
    update public.ai_usage_total set used = used - 1 where day = v_day and used > 0;
  end if;
end;
$$;

revoke all on function public.ai_quota_take(integer) from public, anon;
revoke all on function public.ai_quota_refund(uuid) from public, anon;
grant execute on function public.ai_quota_take(integer) to authenticated;
grant execute on function public.ai_quota_refund(uuid) to authenticated;

commit;
