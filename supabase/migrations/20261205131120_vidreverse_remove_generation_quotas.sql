-- Keep the existing RPC signature compatible with earlier deployments.
create or replace function vidreverse_private.cache_request(
  p_token text,
  p_shortcode text,
  p_visitor text default null,
  p_lease uuid default null,
  p_prompt text default null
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
      delete from vidreverse_private.cache where shortcode = p_shortcode and lease = p_lease;
    else
      update vidreverse_private.cache
      set prompt = p_prompt, lease = null, expires_at = now() + interval '30 days'
      where shortcode = p_shortcode and lease = p_lease;
    end if;
    return jsonb_build_object('state', 'done');
  end if;

  select * into saved from vidreverse_private.cache
  where shortcode = p_shortcode and expires_at > now();
  if found then
    if saved.prompt is not null then
      return jsonb_build_object('state', 'hit', 'prompt', saved.prompt);
    end if;
    return jsonb_build_object('state', 'pending');
  end if;

  -- Serialize cache misses for the same clip so only one request generates it.
  perform pg_advisory_xact_lock(hashtextextended('vidreverse:' || p_shortcode, 0));
  select * into saved from vidreverse_private.cache
  where shortcode = p_shortcode and expires_at > now();
  if found then
    if saved.prompt is not null then
      return jsonb_build_object('state', 'hit', 'prompt', saved.prompt);
    end if;
    return jsonb_build_object('state', 'pending');
  end if;

  new_lease := gen_random_uuid();
  insert into vidreverse_private.cache (shortcode, lease, expires_at)
  values (p_shortcode, new_lease, now() + interval '4 minutes')
  on conflict (shortcode) do update
  set prompt = null, lease = excluded.lease, expires_at = excluded.expires_at;

  return jsonb_build_object('state', 'claimed', 'lease', new_lease);
end;
$$;
