begin;
create table sahay.trade_documents (
 id uuid primary key, entity_id uuid not null references sahay.entities,
 kind text not null check(kind in ('estimate','proforma','sale-order','challan','purchase-order')),
 party_id uuid not null, item_id uuid not null,
 units bigint not null check(units between 1 and 1000000),
 unit_price bigint not null check(unit_price>0),
 document_date date not null, due_date date,
 notes text not null default '' check(length(notes)<=300),
 version integer not null default 1,
 payload jsonb not null,
 source_id uuid,
 converted_document_id uuid,
 converted_posting_id uuid,
 created_at timestamptz not null default now(),
 unique(entity_id,id),
 check(units*unit_price<=1000000000000),
 foreign key(entity_id,party_id) references sahay.parties(entity_id,id),
 foreign key(entity_id,item_id) references sahay.items(entity_id,id),
 foreign key(entity_id,source_id) references sahay.trade_documents(entity_id,id),
 foreign key(entity_id,converted_document_id) references sahay.trade_documents(entity_id,id),
 foreign key(entity_id,converted_posting_id) references sahay.postings(entity_id,id)
);
alter table sahay.trade_documents enable row level security;

create function public.sahay_document_snapshot(p_entity uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 perform sahay.require_member(p_entity);
 return public.sahay_accounting_snapshot(p_entity)||jsonb_build_object('documents',
  coalesce((select jsonb_agg(to_jsonb(d)-'payload' order by created_at desc) from sahay.trade_documents d where entity_id=p_entity),'[]'));
end $$;

create function public.sahay_save_document(p_entity uuid,p_data jsonb) returns uuid
language plpgsql security definer set search_path='' as $$
declare
 target uuid:=(p_data->>'id')::uuid;
 existing sahay.trade_documents;
 k text:=p_data->>'kind';
begin
 perform sahay.require_member(p_entity);
 perform 1 from sahay.entities where id=p_entity for update;
 select * into existing from sahay.trade_documents where id=target;
 if found then
  if existing.entity_id<>p_entity then raise exception 'Document access denied' using errcode='42501'; end if;
  if existing.payload=p_data then return target; end if;
  if existing.converted_document_id is not null or existing.converted_posting_id is not null then raise exception 'Converted document cannot be edited'; end if;
  if existing.version<>coalesce((p_data->>'version')::integer,-1) or existing.kind is distinct from k then raise exception 'Document changed. Reload before editing'; end if;
 end if;
 if not exists(select 1 from sahay.parties where id=(p_data->>'party_id')::uuid and entity_id=p_entity
  and kind=case when k='purchase-order' then 'supplier' else 'customer' end) then raise exception 'Select a matching party'; end if;
 if not exists(select 1 from sahay.items where id=(p_data->>'item_id')::uuid and entity_id=p_entity) then raise exception 'Select an item'; end if;
 insert into sahay.trade_documents(id,entity_id,kind,party_id,item_id,units,unit_price,document_date,due_date,notes,payload)
 values(target,p_entity,k,(p_data->>'party_id')::uuid,(p_data->>'item_id')::uuid,(p_data->>'units')::bigint,
  (p_data->>'unit_price')::bigint,(p_data->>'date')::date,nullif(p_data->>'due','')::date,coalesce(p_data->>'notes',''),p_data)
 on conflict(id) do update set party_id=excluded.party_id,item_id=excluded.item_id,units=excluded.units,
  unit_price=excluded.unit_price,document_date=excluded.document_date,due_date=excluded.due_date,notes=excluded.notes,
  payload=excluded.payload,version=sahay.trade_documents.version+1;
 return target;
end $$;

create function public.sahay_convert_document(p_entity uuid,p_document uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare doc sahay.trade_documents; target uuid; posting_kind text;
begin
 perform sahay.require_member(p_entity);
 perform 1 from sahay.entities where id=p_entity for update;
 select * into doc from sahay.trade_documents where id=p_document and entity_id=p_entity;
 if not found then raise exception 'Document unavailable'; end if;
 if doc.converted_document_id is not null then return jsonb_build_object('route','sale-order','id',doc.converted_document_id); end if;
 posting_kind:=case when doc.kind='purchase-order' then 'purchase' else 'sale' end;
 if doc.converted_posting_id is not null then
  return jsonb_build_object('route',case when posting_kind='purchase' then 'bill' else 'invoice' end,'id',doc.converted_posting_id);
 end if;
 if doc.kind='estimate' then
  target:=gen_random_uuid();
  insert into sahay.trade_documents(id,entity_id,kind,party_id,item_id,units,unit_price,document_date,due_date,notes,payload,source_id)
   values(target,p_entity,'sale-order',doc.party_id,doc.item_id,doc.units,doc.unit_price,doc.document_date,doc.due_date,doc.notes,'{}',doc.id);
  update sahay.trade_documents set converted_document_id=target where id=doc.id;
  return jsonb_build_object('route','sale-order','id',target);
 end if;
 target:=public.sahay_post(p_entity,doc.id,jsonb_build_object('kind',posting_kind,'party_id',doc.party_id,'item_id',doc.item_id,
   'units',doc.units,'amount',doc.units*doc.unit_price));
 if doc.due_date is not null then
  perform public.sahay_save_planning(p_entity,'dates',jsonb_build_object('id',target,'due',doc.due_date));
 end if;
 update sahay.trade_documents set converted_posting_id=target where id=doc.id;
 return jsonb_build_object('route',case when posting_kind='purchase' then 'bill' else 'invoice' end,'id',target);
end $$;
revoke all on function public.sahay_document_snapshot(uuid), public.sahay_save_document(uuid,jsonb), public.sahay_convert_document(uuid,uuid) from public,anon,authenticated;
grant execute on function public.sahay_document_snapshot(uuid), public.sahay_save_document(uuid,jsonb), public.sahay_convert_document(uuid,uuid) to authenticated;
commit;
