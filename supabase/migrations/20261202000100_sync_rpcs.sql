-- Phase 3, migration 4 of 4: the sync RPCs. Design: docs/04-architecture.md 4.5, docs/05-database.md 5.3,
-- docs/06-api.md 6.2. Both functions run as the calling user (SECURITY INVOKER), so RLS applies to every
-- statement; the only elevated work is two tiny SECURITY DEFINER helpers below.

-- ---------------------------------------------------------------------------------------------------
-- The column whitelist (doc 05 5.3: "a constant map inside the function"). Generated from the table
-- registry in packages/shared/src/sync/tables.ts; `pnpm db:check-registry` fails if the two differ.
-- It never lists user_id or server_updated_at: a client may not send them.
-- ---------------------------------------------------------------------------------------------------
create function public.sync_whitelist() returns jsonb
language sql immutable
set search_path = ''
as $$ select '{"user_preferences":["id","created_at","updated_at","deleted_at","theme","reduce_motion","haptics_enabled","week_start","work_start","work_end","work_days","energy_peak","default_reminder_offset_min","default_project_id","daily_plan_time","evening_review_time","weekly_report_dow","quiet_start","quiet_end","notif","ai_enabled","ai_context_level","ai_memory_enabled","ai_model_tier","ai_muted_suggestions","voice_enabled","voice_locale"],"workspaces":["id","created_at","updated_at","deleted_at","name","color","icon","position","archived_at"],"projects":["id","created_at","updated_at","deleted_at","workspace_id","name","description","color","icon","default_view","target_date","position","archived_at"],"sections":["id","created_at","updated_at","deleted_at","project_id","name","position","is_done_section"],"categories":["id","created_at","updated_at","deleted_at","name","color","icon","position"],"tags":["id","created_at","updated_at","deleted_at","name","color"],"saved_filters":["id","created_at","updated_at","deleted_at","name","icon","definition","position"],"goals":["id","created_at","updated_at","deleted_at","workspace_id","title","description","horizon","color","target_date","manual_progress","position","completed_at","archived_at"],"milestones":["id","created_at","updated_at","deleted_at","goal_id","title","target_date","position","completed_at"],"tasks":["id","created_at","updated_at","deleted_at","title","notes","priority","project_id","section_id","parent_task_id","category_id","goal_id","milestone_id","position","due_date","due_time","due_at","planned_date","duration_min","rrule","recurrence_mode","completed_at","archived_at","source"],"task_tags":["id","created_at","updated_at","deleted_at","task_id","tag_id"],"task_completions":["id","created_at","updated_at","deleted_at","task_id","occurrence_date","completed_at","was_on_time","priority","project_id","category_id"],"reminders":["id","created_at","updated_at","deleted_at","task_id","kind","offset_min","remind_at"],"attachments":["id","created_at","updated_at","deleted_at","task_id","storage_path","file_name","mime_type","size_bytes","width","height","uploaded_at"],"task_comments":["id","created_at","updated_at","deleted_at","task_id","body"],"time_blocks":["id","created_at","updated_at","deleted_at","task_id","title","start_at","end_at","source","external_event_id"],"habits":["id","created_at","updated_at","deleted_at","name","icon","color","schedule_type","weekdays","times_per_week","interval_days","target_count","unit","reminder_times","start_date","position","paused_at","archived_at"],"habit_logs":["id","created_at","updated_at","deleted_at","habit_id","log_date","count","note"],"habit_pauses":["id","created_at","updated_at","deleted_at","habit_id","start_date","end_date"]}'::jsonb $$;

-- Columns that exist on the server only and are never returned by sync_pull.
create function public.sync_server_only(tbl text) returns text[]
language sql immutable
set search_path = ''
as $$ select case tbl when 'reminders' then array['safety_sent_at'] else array[]::text[] end $$;

-- ---------------------------------------------------------------------------------------------------
-- Definer helpers. user_sync_state and push_devices are not writable by clients (doc 05 5.2), but a
-- user's own push must wake their other devices, and a pull must stamp the device that made it.
-- ---------------------------------------------------------------------------------------------------

-- Wakes the caller's other devices: Realtime delivers the changed user_sync_state row.
create function public.touch_my_sync_state() returns void
language sql security definer
set search_path = ''
as $$
  insert into public.user_sync_state (user_id, last_change_at)
  values ((select auth.uid()), clock_timestamp())
  on conflict (user_id) do update set last_change_at = excluded.last_change_at
  where (select auth.uid()) is not null;
$$;

-- For server code that writes synced tables (doc 05 5.3). Service role only.
create function public.touch_sync_state(uid uuid) returns void
language sql security definer
set search_path = ''
as $$
  insert into public.user_sync_state (user_id, last_change_at) values (uid, clock_timestamp())
  on conflict (user_id) do update set last_change_at = excluded.last_change_at;
$$;

-- Marks one of the caller's devices as fully synced (used by the Phase 6 reminder safety net).
create function public.stamp_device_synced(p_device uuid) returns void
language sql security definer
set search_path = ''
as $$
  update public.push_devices set last_synced_at = clock_timestamp()
  where id = p_device and user_id = (select auth.uid());
$$;

revoke all on function public.touch_my_sync_state() from public, anon, authenticated;
revoke all on function public.touch_sync_state(uuid) from public, anon, authenticated;
revoke all on function public.stamp_device_synced(uuid) from public, anon, authenticated;
grant execute on function public.touch_my_sync_state() to authenticated;
grant execute on function public.stamp_device_synced(uuid) to authenticated;
grant execute on function public.touch_sync_state(uuid) to service_role;

-- ---------------------------------------------------------------------------------------------------
-- sync_push(mutations) -> { results: [{ id, status, code? }] }
-- ---------------------------------------------------------------------------------------------------
create function public.sync_push(mutations jsonb) returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  wl         constant jsonb := public.sync_whitelist();
  uid        constant uuid := (select auth.uid());
  m          jsonb;
  results    jsonb := '[]'::jsonb;
  v_id       uuid;
  v_table    text;
  v_op       text;
  v_row      uuid;
  v_data     jsonb;
  v_guard    jsonb;
  v_current  jsonb;
  v_status   text;
  v_code     text;
  v_cols     text;
  v_set      text;
  g          text;
  v_changed  boolean := false;
begin
  if uid is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  if jsonb_typeof(mutations) is distinct from 'array' or jsonb_array_length(mutations) > 100 then
    raise exception 'mutations must be an array of at most 100' using errcode = '22023';
  end if;

  for m in select value from jsonb_array_elements(mutations) loop
    v_status := null;
    v_code := null;
    begin
      -- Everything in this block is one subtransaction: if it raises, none of its writes remain.
      v_id    := (m ->> 'id')::uuid;
      v_table := m ->> 'table';
      v_op    := m ->> 'op';
      v_row   := (m ->> 'rowId')::uuid;
      v_data  := m -> 'data';
      v_guard := m -> 'guard';

      if exists (select 1 from public.processed_mutations where mutation_id = v_id) then
        v_status := 'duplicate';
      else
        if not (wl ? v_table) then
          raise exception 'unknown_table' using errcode = 'P0001';
        end if;
        if v_op not in ('insert', 'update', 'delete') then
          raise exception 'unknown_op' using errcode = 'P0001';
        end if;
        if v_op <> 'delete' and jsonb_typeof(v_data) is distinct from 'object' then
          raise exception 'data_required' using errcode = 'P0001';
        end if;
        if v_op = 'delete' then
          v_data := null;
        elsif exists (select 1 from jsonb_object_keys(v_data) k where not ((wl -> v_table) ? k)) then
          raise exception 'column_not_allowed' using errcode = 'P0001';
        end if;
        if v_data ? 'id' and (v_data ->> 'id')::uuid <> v_row then
          raise exception 'id_mismatch' using errcode = 'P0001';
        end if;
        if v_guard is not null then
          if jsonb_typeof(v_guard) <> 'object' then
            raise exception 'bad_guard' using errcode = 'P0001';
          end if;
          if exists (select 1 from jsonb_object_keys(v_guard) k where not ((wl -> v_table) ? k)) then
            raise exception 'column_not_allowed' using errcode = 'P0001';
          end if;
        end if;

        -- The row as this user sees it (RLS hides other users' rows, so those read as absent).
        execute format('select to_jsonb(t) from public.%I t where t.id = $1', v_table)
          into v_current using v_row;

        if v_op = 'insert' and v_current is null then
          v_data := v_data || jsonb_build_object('id', v_row);
          select string_agg(quote_ident(k), ', ') into v_cols from jsonb_object_keys(v_data) k;
          execute format(
            'insert into public.%1$I (%2$s) select %2$s from jsonb_populate_record(null::public.%1$I, $1)',
            v_table, v_cols) using v_data;
          v_status := 'applied';
        elsif v_op = 'delete' then
          if v_current is null then
            v_status := 'missing';
          else
            execute format('update public.%I set deleted_at = now() where id = $1 and deleted_at is null', v_table)
              using v_row;
            v_status := 'applied';
          end if;
        elsif v_current is null then
          v_status := 'missing';                       -- update of an absent row
        elsif v_op = 'update'
              and v_current -> 'deleted_at' <> 'null'::jsonb
              and not (v_data ? 'deleted_at' and v_data -> 'deleted_at' = 'null'::jsonb) then
          v_status := 'ignored_deleted';
        else
          v_status := 'applied';
          if v_op = 'update' and v_guard is not null then
            for g in select jsonb_object_keys(v_guard) loop
              if (v_current -> g) is distinct from (v_guard -> g) then
                v_status := 'guard_failed';
                exit;
              end if;
            end loop;
          end if;
          if v_status = 'applied' then
            -- update, or an insert whose row already exists: apply the data as a patch
            v_data := v_data - 'id';
            select string_agg(format('%1$I = (s.r).%1$I', k), ', ') into v_set from jsonb_object_keys(v_data) k;
            if v_set is not null then
              execute format(
                'update public.%1$I t set %2$s from (select jsonb_populate_record(null::public.%1$I, $1) as r) s where t.id = $2',
                v_table, v_set) using v_data, v_row;
            end if;
          end if;
        end if;

        if v_status = 'applied' then v_changed := true; end if;
        insert into public.processed_mutations (mutation_id, user_id) values (v_id, uid);
      end if;
    exception when others then
      v_status := 'rejected';
      v_code := case when sqlstate = 'P0001' then sqlerrm else sqlstate end;
    end;

    results := results || jsonb_build_array(
      case when v_code is null
        then jsonb_build_object('id', m ->> 'id', 'status', v_status)
        else jsonb_build_object('id', m ->> 'id', 'status', v_status, 'code', v_code)
      end);
  end loop;

  if v_changed then
    perform public.touch_my_sync_state();
  end if;
  return jsonb_build_object('results', results);
end
$$;

-- ---------------------------------------------------------------------------------------------------
-- sync_pull(cursors, lim, device_id, refetch)
--   -> { changes, cursors, hasMore, serverTime, missing }
-- A cursor is "<instant>" or, in the middle of a paged pull, "<instant>|<row id>" (a keyset position,
-- so rows that share an instant are never skipped at a page edge). On the last page the cursor is
-- least(newest instant returned, now - 2 s): rows that commit a moment after their trigger timestamp
-- are re-read, never missed (doc 04 4.5). `refetch` ({table: [ids]}) returns those rows whatever the
-- cursor says, and lists in `missing` the ids the server does not have: how a client reverts a
-- rejected mutation.
-- ---------------------------------------------------------------------------------------------------
create function public.sync_pull(
  cursors   jsonb default '{}'::jsonb,
  lim       int default 500,
  device_id uuid default null,
  refetch   jsonb default null
) returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  wl         constant jsonb := public.sync_whitelist();
  uid        constant uuid := (select auth.uid());
  fmt        constant text := 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"';
  overlap    constant timestamptz := clock_timestamp() - interval '2 seconds';
  remaining  int := least(greatest(coalesce(lim, 500), 1), 500);
  changes    jsonb := '{}'::jsonb;
  out_cur    jsonb := '{}'::jsonb;
  max_cur    jsonb := '{}'::jsonb;
  missing   jsonb := '{}'::jsonb;
  has_more   boolean := false;
  t          text;
  cur        text;
  cur_ts     timestamptz;
  cur_id     uuid;
  page       jsonb;
  n          int;
  truncated  boolean;
  last_ts    timestamptz;
  last_id    uuid;
  ids        uuid[];
  found_rows jsonb;
  found_ids  uuid[];
begin
  if uid is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;

  for t in select jsonb_object_keys(wl) order by 1 loop
    cur := nullif(cursors ->> t, '');
    if remaining = 0 then
      has_more := true;                                  -- not looked at yet: another page will tell
      if cur is not null then out_cur := out_cur || jsonb_build_object(t, cur); end if;
      continue;
    end if;

    cur_ts := coalesce(nullif(split_part(coalesce(cur, ''), '|', 1), '')::timestamptz, '-infinity'::timestamptz);
    cur_id := nullif(split_part(coalesce(cur, ''), '|', 2), '')::uuid;

    execute format($q$
      with page as (
        select x.*, row_number() over (order by x.ts, x.id) as rn
        from (
          select tt.id, tt.server_updated_at as ts, to_jsonb(tt) - $4 as j
          from public.%I tt
          where tt.user_id = $5
            and (tt.server_updated_at, tt.id) > ($1, coalesce($2, 'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid))
          order by tt.server_updated_at, tt.id
          limit $3 + 1
        ) x
      )
      select coalesce(jsonb_agg(j order by ts, id) filter (where rn <= $3), '[]'::jsonb),
             (count(*) filter (where rn <= $3))::int,
             coalesce(bool_or(rn > $3), false),
             (array_agg(ts order by ts desc, id desc) filter (where rn <= $3))[1],
             (array_agg(id order by ts desc, id desc) filter (where rn <= $3))[1]
      from page
    $q$, t)
      into page, n, truncated, last_ts, last_id
      using cur_ts, cur_id, remaining, public.sync_server_only(t), uid;

    if n > 0 then
      changes := changes || jsonb_build_object(t, page);
    end if;

    -- out_cur: where to resume if more pages follow (exact, so nothing is re-read mid-pull).
    -- max_cur: the newest instant known for the table, clamped below only when the pull is complete.
    if n > 0 then
      out_cur := out_cur || jsonb_build_object(t, to_char(last_ts at time zone 'UTC', fmt) || '|' || last_id::text);
      max_cur := max_cur || jsonb_build_object(t, last_ts);
      remaining := remaining - n;
      if truncated then
        has_more := true;
        remaining := 0;
      end if;
    elsif cur is not null then
      out_cur := out_cur || jsonb_build_object(t, cur);
      max_cur := max_cur || jsonb_build_object(t, cur_ts);
    end if;
  end loop;

  if not has_more then
    -- The pull reached the end: hand back overlap-clamped plain cursors (rows that commit a moment
    -- after their trigger timestamp are re-read next time, never missed).
    out_cur := '{}'::jsonb;
    for t in select jsonb_object_keys(wl) loop
      out_cur := out_cur || jsonb_build_object(t, to_char(
        least(coalesce((max_cur ->> t)::timestamptz, overlap), overlap) at time zone 'UTC', fmt));
    end loop;
  end if;

  -- Explicit re-reads (a rejected mutation: bring back the server's version, or learn the row is gone).
  if refetch is not null and jsonb_typeof(refetch) = 'object' then
    for t in select k from jsonb_object_keys(refetch) k where wl ? k loop
      select coalesce(array_agg(e::uuid), array[]::uuid[]) into ids
      from (select jsonb_array_elements_text(refetch -> t) as e limit 100) s;
      execute format(
        'select coalesce(jsonb_agg(to_jsonb(tt) - $1), ''[]''::jsonb), coalesce(array_agg(tt.id), array[]::uuid[])
           from public.%I tt where tt.id = any($2) and tt.user_id = $3', t)
        into found_rows, found_ids using public.sync_server_only(t), ids, uid;
      if jsonb_array_length(found_rows) > 0 then
        changes := changes || jsonb_build_object(t, coalesce(changes -> t, '[]'::jsonb) || found_rows);
      end if;
      if cardinality(ids) > cardinality(found_ids) then
        missing := missing || jsonb_build_object(t, to_jsonb(array(select i from unnest(ids) i where i <> all(found_ids))));
      end if;
    end loop;
  end if;

  -- Only a pull that reached the end counts as "this device is up to date" (reminder safety net).
  if device_id is not null and not has_more then
    perform public.stamp_device_synced(device_id);
  end if;

  return jsonb_build_object(
    'changes', changes,
    'cursors', out_cur,
    'hasMore', has_more,
    'serverTime', to_char(clock_timestamp() at time zone 'UTC', fmt),
    'missing', missing);
end
$$;

revoke all on function public.sync_whitelist() from public, anon, authenticated;
revoke all on function public.sync_server_only(text) from public, anon, authenticated;
revoke all on function public.sync_push(jsonb) from public, anon, authenticated;
revoke all on function public.sync_pull(jsonb, int, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.sync_whitelist() to authenticated;
grant execute on function public.sync_server_only(text) to authenticated;
grant execute on function public.sync_push(jsonb) to authenticated;
grant execute on function public.sync_pull(jsonb, int, uuid, jsonb) to authenticated;
