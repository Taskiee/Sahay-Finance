begin;
create table sahay.ai_requests(entity_id uuid not null references sahay.entities,user_id uuid not null references auth.users,request_id uuid not null,fingerprint text not null check(fingerprint~'^[a-f0-9]{64}$'),claim uuid,status text not null check(status in ('pending','complete','failed')),result jsonb,claimed_at timestamptz not null default now(),primary key(entity_id,user_id,request_id));
create table sahay.ai_attempts(id uuid primary key,entity_id uuid not null,user_id uuid not null,request_id uuid not null,created_at timestamptz not null default now(),foreign key(entity_id,user_id,request_id) references sahay.ai_requests(entity_id,user_id,request_id));
create index on sahay.ai_attempts(created_at);
create table sahay.ai_sale_drafts(entity_id uuid not null,user_id uuid not null,request_id uuid not null,version integer not null default 1,data jsonb not null,review jsonb not null,invoice_id uuid,created_at timestamptz not null default now(),primary key(entity_id,user_id,request_id),foreign key(entity_id,user_id,request_id) references sahay.ai_requests(entity_id,user_id,request_id));
alter table sahay.ai_requests enable row level security;alter table sahay.ai_attempts enable row level security;alter table sahay.ai_sale_drafts enable row level security;

create function sahay.ai_sale_review(p_entity uuid,p_data jsonb) returns jsonb language plpgsql stable set search_path='' as $$
declare customer sahay.parties;product sahay.items;line jsonb;lines jsonb:='[]';total numeric:=0;quantity bigint;price bigint;due date;
begin
 if p_data->>'kind' is distinct from 'sale' or p_data->>'terms' is distinct from 'credit' or jsonb_typeof(p_data->'lines') is distinct from 'array' then raise exception 'Only credit sale drafts are supported';end if;
 if jsonb_array_length(p_data->'lines') not between 1 and 10 then raise exception 'Use 1 to 10 sale lines';end if;
 select * into customer from sahay.parties where entity_id=p_entity and id=(p_data->>'party_id')::uuid and kind='customer';
 if not found then raise exception 'Select a saved customer';end if;
 due:=(p_data->>'due_date')::date;if due is null or due<(now() at time zone 'Asia/Kolkata')::date then raise exception 'Choose a current or future due date';end if;
 if (select count(distinct value->>'item_id') from jsonb_array_elements(p_data->'lines'))<>jsonb_array_length(p_data->'lines') then raise exception 'Combine repeated items into one line';end if;
 for line in select value from jsonb_array_elements(p_data->'lines') loop
  if (line->>'units')!~'^[0-9]+$' or (line->>'price')!~'^[0-9]+$' then raise exception 'Enter a whole quantity and price in paise';end if;
  quantity:=(line->>'units')::bigint;price:=(line->>'price')::bigint;
  if quantity is null or quantity not between 1 and 1000000 or price is null or price<=0 then raise exception 'Enter a positive quantity and price';end if;
  select * into product from sahay.items where entity_id=p_entity and id=(line->>'item_id')::uuid;
  if not found then raise exception 'Select a saved item';end if;
  if quantity>product.units then raise exception 'Not enough stock for %',product.name;end if;
  total:=total+quantity::numeric*price;if total>1000000000000 then raise exception 'Sale total is too large';end if;
  lines:=lines||jsonb_build_array(jsonb_build_object('item_id',product.id,'name',product.name,'units',quantity,'price',price,'stock_units',product.units,'stock_value',product.value_paise,'saved_sale_price',product.sale_price));
 end loop;
 return jsonb_build_object('party_id',customer.id,'party_name',customer.name,'due_date',due,'terms','credit','lines',lines,'total',total);
end $$;
revoke all on function sahay.ai_sale_review(uuid,jsonb) from public,anon,authenticated;

create function public.sahay_ai_request(p_entity uuid,p_request uuid,p_fingerprint text,p_action text,p_claim uuid default null,p_result jsonb default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare saved sahay.ai_requests;draft jsonb;review jsonb;claim uuid;saved_invoice uuid;day_start timestamptz:=date_trunc('day',now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata';
begin
 perform sahay.require_editor(p_entity);
 -- One shared lock makes daily and short-term limits apply across users/businesses.
 perform pg_advisory_xact_lock(2026111920);
 select * into saved from sahay.ai_requests where entity_id=p_entity and user_id=auth.uid() and request_id=p_request for update;
 if found and saved.fingerprint is distinct from p_fingerprint then raise exception 'AI request already used for another message';end if;
 if p_action='begin' then
  if saved.status='complete' then
   select invoice_id into saved_invoice from sahay.ai_sale_drafts where entity_id=p_entity and user_id=auth.uid() and request_id=p_request;
   if saved_invoice is not null then saved.result:=saved.result||jsonb_build_object('text','This credit sale has already been saved.','invoice_id',saved_invoice);end if;
   return jsonb_build_object('cached',saved.result);
  end if;
  if saved.status='pending' and saved.claimed_at>now()-interval '90 seconds' then raise exception 'AI request is still processing. Try again shortly';end if;
  if (select count(*) from sahay.ai_attempts where created_at>=day_start)>=100 then raise exception 'Daily AI request limit reached. Use the normal sale form';end if;
  if (select count(*) from sahay.ai_attempts where created_at>now()-interval '1 minute')>=3 then raise exception 'AI is busy. Wait a minute before trying again';end if;
  claim:=gen_random_uuid();
  insert into sahay.ai_requests(entity_id,user_id,request_id,fingerprint,claim,status) values(p_entity,auth.uid(),p_request,p_fingerprint,claim,'pending')
  on conflict(entity_id,user_id,request_id) do update set claim=excluded.claim,status='pending',claimed_at=now(),result=null;
  insert into sahay.ai_attempts(id,entity_id,user_id,request_id) values(claim,p_entity,auth.uid(),p_request);
  return jsonb_build_object('claim',claim);
 elsif p_action in ('finish','fail') then
  if saved.status is distinct from 'pending' or saved.claim is distinct from p_claim then raise exception 'AI request is no longer active';end if;
  if p_action='fail' then update sahay.ai_requests set status='failed' where entity_id=p_entity and user_id=auth.uid() and request_id=p_request;return '{}';end if;
  if p_result is null or octet_length(p_result::text)>20000 or jsonb_typeof(p_result->'text') is distinct from 'string' then raise exception 'Invalid AI response';end if;
  if p_result?'proposal' then
   draft:=p_result->'proposal';review:=sahay.ai_sale_review(p_entity,draft);
   insert into sahay.ai_sale_drafts(entity_id,user_id,request_id,data,review) values(p_entity,auth.uid(),p_request,draft,review);
   p_result:=(p_result-'proposal')||jsonb_build_object('draft',jsonb_build_object('request_id',p_request,'version',1,'review',review));
  end if;
  update sahay.ai_requests set status='complete',result=p_result where entity_id=p_entity and user_id=auth.uid() and request_id=p_request;
  return p_result;
 else raise exception 'Unknown AI request action';end if;
end $$;

create function public.sahay_ai_sale(p_entity uuid,p_request uuid,p_action text,p_version integer default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare draft sahay.ai_sale_drafts;current_review jsonb;invoice uuid;
begin
 perform sahay.require_editor(p_entity);
 perform 1 from sahay.entities where id=p_entity for update;
 select * into draft from sahay.ai_sale_drafts where entity_id=p_entity and user_id=auth.uid() and request_id=p_request for update;
 if not found then raise exception 'Sale draft unavailable for this account';end if;
 if draft.invoice_id is not null then return jsonb_build_object('invoice_id',draft.invoice_id);end if;
 if draft.created_at<now()-interval '24 hours' then raise exception 'Sale draft expired. Ask Sahay to prepare it again';end if;
 current_review:=sahay.ai_sale_review(p_entity,draft.data);
 if p_action='review' then
  update sahay.ai_sale_drafts set review=current_review,version=version+1 where entity_id=p_entity and user_id=auth.uid() and request_id=p_request returning version into draft.version;
  return jsonb_build_object('request_id',p_request,'version',draft.version,'review',current_review);
 elsif p_action='confirm' then
  if p_version is distinct from draft.version then raise exception 'Sale review changed. Refresh the review';end if;
  if current_review is distinct from draft.review then raise exception 'Source data or stock changed. Refresh the review before confirming';end if;
  invoice:=public.sahay_post_bundle(p_entity,p_request,draft.data-'terms');
  update sahay.ai_sale_drafts set invoice_id=invoice where entity_id=p_entity and user_id=auth.uid() and request_id=p_request;
  return jsonb_build_object('invoice_id',invoice);
 else raise exception 'Unknown sale draft action';end if;
end $$;
revoke all on function public.sahay_ai_request(uuid,uuid,text,text,uuid,jsonb),public.sahay_ai_sale(uuid,uuid,text,integer) from public,anon,authenticated;
grant execute on function public.sahay_ai_request(uuid,uuid,text,text,uuid,jsonb),public.sahay_ai_sale(uuid,uuid,text,integer) to authenticated;
notify pgrst,'reload schema';
commit;
