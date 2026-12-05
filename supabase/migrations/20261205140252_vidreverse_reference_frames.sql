create table vidreverse_private.reference_frames (
  shortcode text primary key check (shortcode ~ '^[A-Za-z0-9_-]{5,32}$'),
  id uuid not null unique default gen_random_uuid(),
  frames jsonb not null check (jsonb_typeof(frames) = 'array' and jsonb_array_length(frames) between 1 and 3)
);

alter table vidreverse_private.reference_frames enable row level security;
revoke all on vidreverse_private.reference_frames from public, anon, authenticated;

create function vidreverse_private.reference_frames_request(
  p_token text,
  p_shortcode text default null,
  p_frames jsonb default null,
  p_set uuid default null,
  p_index integer default null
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
    if p_index is null or p_index < 0 or p_index > 2 then
      return null;
    end if;
    return (
      select frames->p_index->'jpeg' from vidreverse_private.reference_frames where id = p_set
    );
  end if;

  if p_frames is not null then
    if jsonb_typeof(p_frames) <> 'array' or jsonb_array_length(p_frames) not between 1 and 3 then
      raise invalid_parameter_value;
    end if;
    if exists (
      select 1 from jsonb_array_elements(p_frames) frame
      where coalesce(jsonb_typeof(frame->'seconds'), '') <> 'number'
         or coalesce(length(frame->>'jpeg'), 0) not between 4 and 140000
    ) then
      raise invalid_parameter_value;
    end if;
    insert into vidreverse_private.reference_frames (shortcode, frames)
    values (p_shortcode, p_frames)
    on conflict (shortcode) do nothing;
  end if;

  select * into saved from vidreverse_private.reference_frames where shortcode = p_shortcode;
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

create function public.vidreverse_reference_frames(
  p_token text,
  p_shortcode text default null,
  p_frames jsonb default null,
  p_set uuid default null,
  p_index integer default null
) returns jsonb
language sql security invoker set search_path = ''
as $$
  select vidreverse_private.reference_frames_request(p_token, p_shortcode, p_frames, p_set, p_index);
$$;

revoke all on function vidreverse_private.reference_frames_request(text, text, jsonb, uuid, integer) from public, anon, authenticated;
revoke all on function public.vidreverse_reference_frames(text, text, jsonb, uuid, integer) from public, anon, authenticated;
grant execute on function vidreverse_private.reference_frames_request(text, text, jsonb, uuid, integer) to anon;
grant execute on function public.vidreverse_reference_frames(text, text, jsonb, uuid, integer) to anon;
