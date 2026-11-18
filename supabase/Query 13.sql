begin;
-- Date changes are atomic across the open lines of an invoice/bill.
create function public.sahay_save_document_dates(p_entity uuid,p_document uuid,p_expected date,p_note text,p_missing_due date default null)
returns void language plpgsql security definer set search_path='' as $$
declare row record; updated integer:=0; is_bundle boolean;
begin
 perform sahay.require_editor(p_entity);
 perform 1 from sahay.entities where id=p_entity for update;
 if p_note is null or length(p_note)>300 then raise exception 'Use a note of up to 300 characters';end if;
 select exists(select 1 from sahay.document_bundles where entity_id=p_entity and id=p_document) into is_bundle;
 for row in select p.id from sahay.postings p where p.entity_id=p_entity and p.kind in ('sale','purchase') and not p.voided
  and (is_bundle and exists(select 1 from sahay.bundle_lines l where l.entity_id=p_entity and l.bundle_id=p_document and l.posting_id=p.id)
    or not is_bundle and p.id=p_document)
  and p.amount>(select coalesce(sum(a.amount),0) from sahay.postings a where a.entity_id=p_entity and a.source_id=p.id and not a.voided and a.kind<>'reversal')
 loop
  insert into sahay.payment_dates(entity_id,posting_id,due_date,expected_date,note)
   values(p_entity,row.id,p_missing_due,p_expected,p_note)
   on conflict(posting_id) do update set due_date=coalesce(sahay.payment_dates.due_date,excluded.due_date),
    expected_date=excluded.expected_date,note=excluded.note;
  updated:=updated+1;
 end loop;
 if updated=0 then raise exception 'No open invoice or bill found in this business';end if;
end $$;
create or replace function public.sahay_dashboard_snapshot(p_entity uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 perform sahay.require_member(p_entity);
 return public.sahay_accounting_snapshot(p_entity)||jsonb_build_object('document_date_editing',true,
  'payment_dates',coalesce((select jsonb_agg(to_jsonb(d)) from sahay.payment_dates d where entity_id=p_entity),'[]'),
  'item_rules',coalesce((select jsonb_agg(to_jsonb(r)) from sahay.item_rules r where entity_id=p_entity),'[]'),
  'cash_plans',coalesce((select jsonb_agg(to_jsonb(p) order by payment_date,id) from sahay.cash_plans p where entity_id=p_entity),'[]'));
end $$;
revoke all on function public.sahay_save_document_dates(uuid,uuid,date,text,date) from public,anon;
grant execute on function public.sahay_save_document_dates(uuid,uuid,date,text,date) to authenticated;
notify pgrst,'reload schema';
commit;
