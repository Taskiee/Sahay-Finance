begin;
create function public.sahay_post(p_entity uuid,p_request uuid,p_data jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare
 k text:=p_data->>'kind'; a bigint:=(p_data->>'amount')::bigint;
 q bigint:=coalesce((p_data->>'units')::bigint,0);
 party uuid:=(p_data->>'party_id')::uuid; item uuid:=(p_data->>'item_id')::uuid;
 src uuid:=(p_data->>'source_id')::uuid; acct text:=p_data->>'account';
 old sahay.postings; original sahay.postings; stock sahay.items;
 c bigint:=0; remaining bigint; returned bigint; returned_cost bigint; result uuid;
 debit text; credit text; delta bigint:=0;
begin
 perform sahay.require_member(p_entity);
 perform 1 from sahay.entities where id=p_entity for update;
 select * into old from sahay.postings where entity_id=p_entity and request_id=p_request;
 if found then
  if old.payload is distinct from p_data then raise exception 'Request already used for different data'; end if;
  return old.id;
 end if;
 if a is null or a<=0 or a>1000000000000 or q<0 or q>1000000 then raise exception 'Invalid amount or quantity'; end if;
 if k in ('receipt','payment','sale_return','purchase_return') then
  select * into original from sahay.postings where entity_id=p_entity and id=src;
  if not found or original.kind<>(case when k in ('receipt','sale_return') then 'sale' else 'purchase' end) then
   raise exception 'Select a matching source document';
  end if;
  select original.amount-coalesce(sum(amount),0),
   coalesce(sum(units) filter(where kind in ('sale_return','purchase_return')),0),
   coalesce(sum(cost) filter(where kind in ('sale_return','purchase_return')),0)
  into remaining,returned,returned_cost from sahay.postings where entity_id=p_entity and source_id=src;
  if a>remaining then raise exception 'Amount exceeds outstanding balance'; end if;
  party:=original.party_id;
  if k in ('sale_return','purchase_return') then
   if q<=0 or q>original.units-returned then raise exception 'Quantity exceeds returnable stock'; end if;
   item:=original.item_id;
   c:=round(original.cost::numeric*(returned+q)/original.units)::bigint-returned_cost;
   if a<>round(original.amount::numeric*(returned+q)/original.units)::bigint-
    round(original.amount::numeric*returned/original.units)::bigint then raise exception 'Use the prorated original document amount'; end if;
  else item:=null; q:=0;
  end if;
 else src:=null;
 end if;
 if k in ('purchase','sale') then
  if q<=0 or not exists(select 1 from sahay.parties p where p.entity_id=p_entity and p.id=party
       and p.kind=case when k='sale' then 'customer' else 'supplier' end) then
   raise exception 'Select a matching party and positive quantity';
  end if;
 end if;
 if k in ('purchase','sale','sale_return','purchase_return') then
  select * into stock from sahay.items where entity_id=p_entity and id=item;
  if not found then raise exception 'Select an item'; end if;
  delta:=case when k in ('purchase','sale_return') then q else -q end;
  if stock.units+delta<0 then raise exception 'Insufficient stock'; end if;
  if k='purchase' then c:=a;
  elsif k='sale' then c:=round(stock.value_paise::numeric*q/stock.units)::bigint;
  elsif k='purchase_return' and c<>round(stock.value_paise::numeric*q/stock.units)::bigint then
   raise exception 'Purchase return requires original cost to match current carrying cost';
  end if;
  update sahay.items set units=units+delta,value_paise=value_paise+case when delta>0 then c else -c end
   where entity_id=p_entity and id=item;
 elsif k in ('expense','opening','transfer') then party:=null; item:=null; q:=0;
 end if;
 if k in ('receipt','payment','expense','opening','transfer') and (acct is null or acct not in ('cash','bank')) then
  raise exception 'Choose Cash or Bank';
 end if;
 case k
  when 'purchase' then debit:='inventory'; credit:='payable';
  when 'sale' then debit:='receivable'; credit:='sales';
  when 'receipt' then debit:=acct; credit:='receivable';
  when 'payment' then debit:='payable'; credit:=acct;
  when 'sale_return' then debit:='sales'; credit:='receivable';
  when 'purchase_return' then debit:='payable'; credit:='inventory';
  when 'expense' then debit:='expense'; credit:=acct;
  when 'opening' then debit:=acct; credit:='equity';
  when 'transfer' then debit:=case when acct='cash' then 'bank' else 'cash' end; credit:=acct;
  else raise exception 'Unknown transaction type';
 end case;
 if credit in ('cash','bank') and a>(select coalesce(sum(debit_minus_credit),0) from sahay.journal where entity_id=p_entity and account=credit) then
  raise exception 'Insufficient funds';
 end if;
 insert into sahay.postings(entity_id,request_id,payload,kind,party_id,item_id,source_id,units,amount,cost)
 values(p_entity,p_request,p_data,k,party,item,src,q,a,c) returning id into result;
 insert into sahay.journal values(p_entity,result,debit,a),(p_entity,result,credit,-a);
 if k in ('sale','sale_return') and c>0 then
  insert into sahay.journal values(p_entity,result,'cogs',case when k='sale' then c else -c end),
   (p_entity,result,'inventory',case when k='sale' then -c else c end);
 end if;
 return result;
end $$;
revoke all on function public.sahay_post(uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.sahay_post(uuid,uuid,jsonb) to authenticated;
commit;
