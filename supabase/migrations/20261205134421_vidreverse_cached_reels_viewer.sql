create table vidreverse_private.viewer_settings (
  id boolean primary key default true check (id),
  token_sha256 text not null check (length(token_sha256) = 64)
);

alter table vidreverse_private.viewer_settings enable row level security;
revoke all on vidreverse_private.viewer_settings from public, anon, authenticated;

create function vidreverse_private.cached_reels(
  p_token text,
  p_offset integer default 0,
  p_shortcode text default null
) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  entries jsonb;
  selected text;
  selected_prompt text;
  total bigint;
begin
  if p_token is null or not exists (
    select 1 from vidreverse_private.viewer_settings
    where token_sha256 = encode(sha256(convert_to(p_token, 'UTF8')), 'hex')
  ) then
    raise insufficient_privilege;
  end if;

  select count(*) into total from vidreverse_private.cache
  where prompt is not null and expires_at > now();

  select coalesce(jsonb_agg(
    jsonb_build_object('shortcode', shortcode, 'expiresAt', expires_at)
    order by expires_at desc, shortcode
  ), '[]'::jsonb) into entries
  from (
    select shortcode, expires_at from vidreverse_private.cache
    where prompt is not null and expires_at > now()
    order by expires_at desc, shortcode
    limit 12 offset greatest(p_offset, 0)
  ) page;

  if exists (select 1 from jsonb_array_elements(entries) entry where entry->>'shortcode' = p_shortcode) then
    selected := p_shortcode;
  else
    selected := entries->0->>'shortcode';
  end if;

  select prompt into selected_prompt from vidreverse_private.cache where shortcode = selected;

  return jsonb_build_object('total', total, 'entries', entries, 'selected', selected, 'prompt', selected_prompt);
end;
$$;

create function public.vidreverse_cached_reels(
  p_token text,
  p_offset integer default 0,
  p_shortcode text default null
) returns jsonb
language sql stable security invoker set search_path = ''
as $$
  select vidreverse_private.cached_reels(p_token, p_offset, p_shortcode);
$$;

revoke all on function vidreverse_private.cached_reels(text, integer, text) from public, anon, authenticated;
revoke all on function public.vidreverse_cached_reels(text, integer, text) from public, anon, authenticated;
grant execute on function vidreverse_private.cached_reels(text, integer, text) to anon;
grant execute on function public.vidreverse_cached_reels(text, integer, text) to anon;
