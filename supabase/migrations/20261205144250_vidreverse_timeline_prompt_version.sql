-- Earlier prompt versions stay in the cache while upgraded prompts are generated.
alter table vidreverse_private.cache
  add column prompt_version integer not null default 1 check (prompt_version > 0),
  drop constraint cache_pkey,
  drop constraint cache_prompt_check,
  add primary key (shortcode, prompt_version),
  add constraint cache_prompt_check check (length(prompt) between 1 and 48000);

create view vidreverse_private.latest_cached_prompts with (security_invoker = true) as
select distinct on (shortcode) shortcode, prompt, expires_at
from vidreverse_private.cache
where prompt is not null and expires_at > now()
order by shortcode, prompt_version desc;

revoke all on vidreverse_private.latest_cached_prompts from public, anon, authenticated;

do $$
declare
  viewer regprocedure := to_regprocedure('vidreverse_private.cached_reels(text,integer,text)');
begin
  if viewer is not null then
    execute replace(pg_get_functiondef(viewer), 'from vidreverse_private.cache', 'from vidreverse_private.latest_cached_prompts');
  end if;
end;
$$;

drop function public.vidreverse_cache_request(text, text, text, uuid, text);
drop function vidreverse_private.cache_request(text, text, text, uuid, text);

create or replace function vidreverse_private.cache_request(
  p_token text,
  p_shortcode text,
  p_visitor text default null,
  p_lease uuid default null,
  p_prompt text default null,
  p_version integer default 1
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  saved vidreverse_private.cache%rowtype;
  new_lease uuid;
begin
  if p_token is null or not exists (
    select 1 from vidreverse_private.settings
    where token_sha256 = encode(sha256(convert_to(p_token, 'UTF8')), 'hex')
  ) then
    raise insufficient_privilege;
  end if;

  if p_lease is not null then
    if p_prompt is null then
      delete from vidreverse_private.cache where shortcode = p_shortcode and prompt_version = p_version and lease = p_lease;
    else
      update vidreverse_private.cache
      set prompt = p_prompt, lease = null, expires_at = now() + interval '30 days'
      where shortcode = p_shortcode and prompt_version = p_version and lease = p_lease;
    end if;
    return jsonb_build_object('state', 'done');
  end if;

  select * into saved from vidreverse_private.cache
  where shortcode = p_shortcode and prompt_version = p_version and expires_at > now();
  if found then
    if saved.prompt is not null then
      return jsonb_build_object('state', 'hit', 'prompt', saved.prompt);
    end if;
    return jsonb_build_object('state', 'pending');
  end if;

  -- Serialize cache misses for the same clip so only one request generates it.
  perform pg_advisory_xact_lock(hashtextextended('vidreverse:' || p_shortcode || ':' || p_version, 0));
  select * into saved from vidreverse_private.cache
  where shortcode = p_shortcode and prompt_version = p_version and expires_at > now();
  if found then
    if saved.prompt is not null then
      return jsonb_build_object('state', 'hit', 'prompt', saved.prompt);
    end if;
    return jsonb_build_object('state', 'pending');
  end if;

  new_lease := gen_random_uuid();
  insert into vidreverse_private.cache (shortcode, prompt_version, lease, expires_at)
  values (p_shortcode, p_version, new_lease, now() + interval '4 minutes')
  on conflict (shortcode, prompt_version) do update
  set prompt = null, lease = excluded.lease, expires_at = excluded.expires_at;

  return jsonb_build_object('state', 'claimed', 'lease', new_lease);
end;
$$;

create or replace function vidreverse_private.reference_frames_request(
  p_token text,
  p_shortcode text default null,
  p_frames jsonb default null,
  p_set uuid default null,
  p_index integer default null,
  p_version integer default 1
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  saved vidreverse_private.reference_frames%rowtype;
begin
  if p_token is null or not exists (
    select 1 from vidreverse_private.settings
    where token_sha256 = encode(sha256(convert_to(p_token, 'UTF8')), 'hex')
  ) then
    raise insufficient_privilege;
  end if;

  if p_set is not null then
    if p_index is null or p_index < 0 or p_index > 4 then
      return null;
    end if;
    return (
      select frames->p_index->'jpeg' from vidreverse_private.reference_frames where id = p_set
    );
  end if;

  if p_version is null or p_version not between 1 and 3 then
    raise invalid_parameter_value;
  end if;

  if p_frames is not null then
    if jsonb_typeof(p_frames) <> 'array' or jsonb_array_length(p_frames) not between 1 and 5 then
      raise invalid_parameter_value;
    end if;
    if exists (
      select 1 from jsonb_array_elements(p_frames) frame
      where coalesce(jsonb_typeof(frame->'seconds'), '') <> 'number'
         or coalesce(length(frame->>'jpeg'), 0) not between 4 and 140000
    ) then
      raise invalid_parameter_value;
    end if;
    insert into vidreverse_private.reference_frames (shortcode, selection_version, frames)
    values (p_shortcode, p_version, p_frames)
    on conflict (shortcode, selection_version) do nothing;
  end if;

  select * into saved from vidreverse_private.reference_frames where shortcode = p_shortcode and selection_version = p_version;
  if not found then
    return null;
  end if;
  return jsonb_build_object(
    'id', saved.id,
    'timestamps', (
      select jsonb_agg(frame->'seconds' order by ordinal)
      from jsonb_array_elements(saved.frames) with ordinality as item(frame, ordinal)
    )
  );
end;
$$;


create function public.vidreverse_cache_request(
  p_token text,
  p_shortcode text,
  p_visitor text default null,
  p_lease uuid default null,
  p_prompt text default null,
  p_version integer default 1
) returns jsonb
language sql security invoker set search_path = ''
as $$
  select vidreverse_private.cache_request(p_token, p_shortcode, p_visitor, p_lease, p_prompt, p_version);
$$;

revoke all on function public.vidreverse_cache_request(text, text, text, uuid, text, integer) from public, anon, authenticated;
revoke all on function vidreverse_private.cache_request(text, text, text, uuid, text, integer) from public, anon, authenticated;
grant execute on function public.vidreverse_cache_request(text, text, text, uuid, text, integer) to anon;
grant execute on function vidreverse_private.cache_request(text, text, text, uuid, text, integer) to anon;

notify pgrst, 'reload schema';
