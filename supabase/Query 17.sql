begin;
-- Read-only report snapshot: all existing financial data plus document progress.
create or replace function public.sahay_finance_snapshot(p_entity uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 perform sahay.require_member(p_entity);
 return public.sahay_dashboard_snapshot(p_entity)||jsonb_build_object(
  'operational_reports',true,
  'journal',coalesce((select jsonb_agg(to_jsonb(j)) from sahay.journal j where entity_id=p_entity),'[]'),
  'corrections',coalesce((select jsonb_agg(jsonb_build_object('id',id,'source_id',source_id,'reason',payload->>'reason','created_at',created_at)) from sahay.postings where entity_id=p_entity and kind='reversal'),'[]'),
  'documents',coalesce((select jsonb_agg(to_jsonb(d)-'payload' order by created_at desc) from sahay.trade_documents d where entity_id=p_entity),'[]'),
  'trade_lines',coalesce((select jsonb_agg(to_jsonb(l) order by position) from sahay.trade_lines l where entity_id=p_entity),'[]'),
  'fulfilments',coalesce((select jsonb_agg(to_jsonb(f)-'payload' order by created_at) from sahay.trade_fulfilments f where entity_id=p_entity),'[]'),
  'allocations',coalesce((select jsonb_agg(to_jsonb(a)) from sahay.trade_allocations a where entity_id=p_entity),'[]'));
end $$;
revoke all on function public.sahay_finance_snapshot(uuid) from public,anon;
grant execute on function public.sahay_finance_snapshot(uuid) to authenticated;
notify pgrst,'reload schema';
commit;
