-- Preserve the IDs of previously shared JPEGs while keeping ranked selections separate.
alter table vidreverse_private.reference_frames
  add column selection_version integer not null default 1,
  drop constraint reference_frames_pkey,
  drop constraint reference_frames_frames_check,
  add primary key (shortcode, selection_version),
  add constraint reference_frames_frames_check
    check (jsonb_typeof(frames) = 'array' and jsonb_array_length(frames) between 1 and 5);

drop function public.vidreverse_reference_frames(text, text, jsonb, uuid, integer);
drop function vidreverse_private.reference_frames_request(text, text, jsonb, uuid, integer);

create function vidreverse_private.reference_frames_request(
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

  if p_version is null or p_version not between 1 and 2 then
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

create function public.vidreverse_reference_frames(
  p_token text,
  p_shortcode text default null,
  p_frames jsonb default null,
  p_set uuid default null,
  p_index integer default null,
  p_version integer default 1
) returns jsonb
language sql security invoker set search_path = ''
as $$
  select vidreverse_private.reference_frames_request(p_token, p_shortcode, p_frames, p_set, p_index, p_version);
$$;

revoke all on function vidreverse_private.reference_frames_request(text, text, jsonb, uuid, integer, integer) from public, anon, authenticated;
revoke all on function public.vidreverse_reference_frames(text, text, jsonb, uuid, integer, integer) from public, anon, authenticated;
grant execute on function vidreverse_private.reference_frames_request(text, text, jsonb, uuid, integer, integer) to anon;
grant execute on function public.vidreverse_reference_frames(text, text, jsonb, uuid, integer, integer) to anon;

notify pgrst, 'reload schema';
