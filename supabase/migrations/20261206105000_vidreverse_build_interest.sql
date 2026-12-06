create table vidreverse_private.build_interest (
  id uuid primary key,
  opened_at timestamptz not null default now(),
  responded_at timestamptz,
  email text check (length(email) <= 254),
  price_usd integer check (price_usd between 0 and 50)
);
alter table vidreverse_private.build_interest enable row level security;
revoke all on vidreverse_private.build_interest from public, anon, authenticated;

create function public.vidreverse_record_build_interest(
  p_token text, p_id uuid, p_email text, p_price integer
) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from vidreverse_private.settings
    where token_sha256 = encode(sha256(convert_to(p_token, 'UTF8')), 'hex')) then
    raise insufficient_privilege;
  end if;
  insert into vidreverse_private.build_interest(id) values (p_id) on conflict do nothing;
  if p_email is not null or p_price is not null then
    update vidreverse_private.build_interest
      set email = p_email, price_usd = p_price, responded_at = now()
      where id = p_id and responded_at is null;
  end if;
end;
$$;
revoke all on function public.vidreverse_record_build_interest(text, uuid, text, integer) from public, authenticated;
grant execute on function public.vidreverse_record_build_interest(text, uuid, text, integer) to anon;
notify pgrst, 'reload schema';
