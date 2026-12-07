-- ============================================================================
-- 0023 — Tareas de la semana, tiempo estimado, plazo y enfoque
--        (spec docs/superpowers/specs/2026-12-01-tareas-semana-y-tiempo-design.md).
-- Una tarea puede anotarse para la semana sin día (plan_date null + week_start),
-- llevar hora, tiempo estimado y plazo, y acumular el tiempo real del cronómetro.
-- Idempotente: se puede correr más de una vez en el SQL editor de Supabase.
-- La RLS de tasks y profiles (cada quien sus filas) ya cubre las columnas nuevas:
-- esta migración no abre ningún acceso.
-- ============================================================================

alter table public.tasks alter column plan_date drop not null;

alter table public.tasks add column if not exists week_start date;
alter table public.tasks add column if not exists start_time time;
alter table public.tasks add column if not exists duration_min int;
alter table public.tasks add column if not exists due_date date;
alter table public.tasks add column if not exists spent_seconds int not null default 0;
alter table public.tasks add column if not exists focus_started_at timestamptz;

alter table public.tasks drop constraint if exists tasks_day_or_week_check;
alter table public.tasks
  add constraint tasks_day_or_week_check
  check (plan_date is not null or week_start is not null);

alter table public.tasks drop constraint if exists tasks_start_time_needs_day_check;
alter table public.tasks
  add constraint tasks_start_time_needs_day_check
  check (start_time is null or plan_date is not null);

alter table public.tasks drop constraint if exists tasks_duration_min_check;
alter table public.tasks
  add constraint tasks_duration_min_check
  check (duration_min is null or duration_min between 5 and 600);

alter table public.tasks drop constraint if exists tasks_spent_seconds_check;
alter table public.tasks
  add constraint tasks_spent_seconds_check
  check (spent_seconds >= 0);

create index if not exists tasks_user_week_idx
  on public.tasks (user_id, week_start) where plan_date is null;

alter table public.profiles add column if not exists focus_minutes int not null default 25;
alter table public.profiles add column if not exists break_minutes int not null default 5;

alter table public.profiles drop constraint if exists profiles_focus_minutes_check;
alter table public.profiles
  add constraint profiles_focus_minutes_check
  check (focus_minutes between 5 and 120);

alter table public.profiles drop constraint if exists profiles_break_minutes_check;
alter table public.profiles
  add constraint profiles_break_minutes_check
  check (break_minutes between 1 and 60);
