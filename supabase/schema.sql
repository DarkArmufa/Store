-- Run in Supabase SQL Editor. Safe to run again; no DROP/TRUNCATE of data.
begin;
create table if not exists public.store_gamers_documents (
  collection text not null check (collection in ('users','sessions','admin_sessions','push_devices','categories','listings','rooms','messages','settings','profiles','social_links','rate_limits')),
  id text not null,
  doc jsonb not null check (jsonb_typeof(doc)='object' and doc->>'_id'=id),
  primary key(collection,id)
);
alter table public.store_gamers_documents enable row level security;
revoke all on public.store_gamers_documents from public, anon, authenticated;
grant select,insert,update,delete on public.store_gamers_documents to service_role;
create unique index if not exists "sg_unique_nameKey" on public.store_gamers_documents ((doc->>'nameKey')) where collection='users';
create unique index if not exists "sg_unique_gmailKey" on public.store_gamers_documents ((doc->>'gmailKey')) where collection='users';
create unique index if not exists "sg_unique_categoryKey" on public.store_gamers_documents ((doc->'nameKey')) where collection='categories';
create unique index if not exists "sg_unique_inviteToken" on public.store_gamers_documents ((doc->>'inviteToken')) where collection='rooms' and jsonb_typeof(doc->'inviteToken')='string';
create unique index if not exists "sg_unique_sendKey" on public.store_gamers_documents ((doc->>'sendKey')) where collection='messages';
create index if not exists sg_messages_room on public.store_gamers_documents ((doc->>'roomId'),id desc) where collection='messages';
create index if not exists sg_session_expiry on public.store_gamers_documents ((doc->>'expiresAt')) where collection in ('sessions','admin_sessions','push_devices','rate_limits');
-- Match a scalar or membership in an array (used for group authorization).
create or replace function public.sg_eq(v jsonb, wanted jsonb) returns boolean language sql immutable security invoker set search_path='' as $$
 select coalesce(v=wanted or (jsonb_typeof(v)='array' and jsonb_typeof(wanted)<>'array' and v @> jsonb_build_array(wanted)), v is null and wanted='null'::jsonb, false)
$$;
create or replace function public.sg_match(d jsonb,f jsonb) returns boolean language plpgsql immutable security invoker set search_path='' as $$
declare k text; w jsonb; v jsonb; o text; x jsonb; b boolean;
begin
 for k,w in select key,value from jsonb_each(coalesce(f,'{}')) loop
  if k='$and' then
   if exists(select 1 from jsonb_array_elements(w) a where not public.sg_match(d,a.value)) then return false; end if;
  elsif k='$or' then
   if not exists(select 1 from jsonb_array_elements(w) a where public.sg_match(d,a.value)) then return false; end if;
  else
   v:=d #> string_to_array(k,'.');
   if (case when jsonb_typeof(w)='object' then exists(select 1 from jsonb_object_keys(w) a where left(a,1)='$') else false end) then
    for o,x in select key,value from jsonb_each(w) loop
     case o
      when '$ne' then b:=not public.sg_eq(v,x);
      when '$in' then b:=exists(select 1 from jsonb_array_elements(x) a where public.sg_eq(v,a.value));
      when '$nin' then b:=not exists(select 1 from jsonb_array_elements(x) a where public.sg_eq(v,a.value));
      when '$exists' then b:=(v is not null)=(x='true'::jsonb);
      when '$type' then b:=jsonb_typeof(v)=x#>>'{}';
      when '$gt' then b:=v>x;
      when '$gte' then b:=v>=x;
      when '$lt' then b:=v<x;
      when '$lte' then b:=v<=x;
      when '$regex' then
       if jsonb_typeof(v)='array' then
        b:=exists(select 1 from jsonb_array_elements_text(v) a where case when w->>'$options'='i' then a ~* (x#>>'{}') else a ~ (x#>>'{}') end);
       else b:=case when w->>'$options'='i' then (v#>>'{}') ~* (x#>>'{}') else (v#>>'{}') ~ (x#>>'{}') end; end if;
      when '$options' then b:=true;
      else raise exception 'Unsupported filter operator %',o;
     end case;
     if not coalesce(b,false) then return false; end if;
    end loop;
   elsif not public.sg_eq(v,w) then return false;
   end if;
  end if;
 end loop;
 return true;
end $$;
create or replace function public.sg_project(d jsonb,p jsonb) returns jsonb language plpgsql immutable security invoker set search_path='' as $$
declare k text; v jsonb; r jsonb; path text[]; actual jsonb;
begin
 if p is null or p='{}' then return d; end if;
 if exists(select 1 from jsonb_each(p) e where e.value='1'::jsonb and e.key<>'_id') or p='{"_id":1}'::jsonb then
  r:='{}'; if coalesce(p->'_id','1')='1' then r:=jsonb_build_object('_id',d->'_id'); end if;
  for k,v in select key,value from jsonb_each(p) where value='1'::jsonb loop
   path:=string_to_array(k,'.'); actual:=d#>path;
   if actual is not null then
    if cardinality(path)=1 then r:=r||jsonb_build_object(k,actual);
    elsif cardinality(path)=2 then r:=jsonb_set(r,array[path[1]],coalesce(r->path[1],'{}')||jsonb_build_object(path[2],actual),true);
    else raise exception 'Unsupported projection depth'; end if;
   end if;
  end loop;
 else
  r:=d; for k in select key from jsonb_each(p) where value='0'::jsonb loop r:=r #- string_to_array(k,'.'); end loop;
 end if;
 return r;
end $$;
create or replace function public.sg_apply(d jsonb,u jsonb,is_new boolean) returns jsonb language plpgsql immutable security invoker set search_path='' as $$
declare r jsonb:=d; k text; v jsonb; ar jsonb;
begin
 if is_new then r:=r||coalesce(u->'$setOnInsert','{}'); end if;
 r:=r||coalesce(u->'$set','{}');
 for k in select jsonb_object_keys(coalesce(u->'$unset','{}')) loop r:=r-k; end loop;
 for k,v in select key,value from jsonb_each(coalesce(u->'$max','{}')) loop if r->k is null or r->k < v then r:=jsonb_set(r,array[k],v,true); end if; end loop;
 for k,v in select key,value from jsonb_each(coalesce(u->'$addToSet','{}')) loop
  ar:=coalesce(r->k,'[]'); if not ar @> jsonb_build_array(v) then ar:=ar||jsonb_build_array(v); end if; r:=jsonb_set(r,array[k],ar,true);
 end loop;
 for k,v in select key,value from jsonb_each(coalesce(u->'$pull','{}')) loop
  ar:=coalesce((select jsonb_agg(a.value) from jsonb_array_elements(coalesce(r->k,'[]')) a where a.value<>v),'[]'); r:=jsonb_set(r,array[k],ar,true);
 end loop;
 return r;
end $$;
create or replace function public.sg_catalog_guard() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if new.collection='listings' and (TG_OP='INSERT' or new.doc->>'categoryId' is distinct from old.doc->>'categoryId') then
  if not exists(select 1 from public.store_gamers_documents c where c.collection='categories' and c.id=new.doc->>'categoryId' and c.doc->'deleted' is distinct from 'true'::jsonb and c.doc->'active'='true'::jsonb) then
   raise exception 'Kategori tidak tersedia' using errcode='SG409';
  end if;
 elsif new.collection='categories' and new.doc->'deleted'='true'::jsonb then
  if exists(select 1 from public.store_gamers_documents l where l.collection='listings' and l.doc->>'categoryId'=new.id) then
   raise exception 'Kategori masih digunakan' using errcode='SG409';
  end if;
 end if;
 return new;
end $$;
drop trigger if exists sg_catalog_guard on public.store_gamers_documents;
create trigger sg_catalog_guard before insert or update on public.store_gamers_documents for each row execute function public.sg_catalog_guard();
create or replace function public.store_gamers_rpc(p_op text,p_collection text,p_args jsonb) returns jsonb language plpgsql security invoker set search_path='' as $$
declare f jsonb:=coalesce(p_args->'filter','{}'); p jsonb:=coalesce(p_args->'projection','{}'); u jsonb:=coalesce(p_args->'update','{}');
 r record; d jsonb; newdoc jsonb; result jsonb; n integer:=0; changed integer:=0; ord text:=''; k text; v jsonb; lim integer; offst integer; t text; epoch bigint; until_ms bigint; hits integer;
begin
 if p_collection not in ('users','sessions','admin_sessions','push_devices','categories','listings','rooms','messages','settings','profiles','social_links','rate_limits') then raise exception 'Invalid collection'; end if;
 if p_op='find' then
  -- Sort keys are data, quoted with format(%L); never interpolated as SQL identifiers.
  for k,v in select key,value from jsonb_each(coalesce(p_args->'sort','{}')) loop
   ord:=ord||format('doc #> %L::text[] %s NULLS LAST, ',string_to_array(k,'.')::text,case when v='-1' then 'DESC' else 'ASC' end);
  end loop;
  -- Explicit sort order is supplied as an array because JSONB object key order is not stable.
  if p_args ? 'sortKeys' then
   ord:=''; for k in select jsonb_array_elements_text(p_args->'sortKeys') loop
    ord:=ord||format('doc #> %L::text[] %s NULLS LAST, ',string_to_array(k,'.')::text,case when p_args->'sort'->k='-1' then 'DESC' else 'ASC' end);
   end loop;
  end if;
  lim:=least(greatest(coalesce((p_args->>'limit')::int,100000),0),100000); offst:=greatest(coalesce((p_args->>'skip')::int,0),0);
  execute 'select coalesce(jsonb_agg(public.sg_project(q.doc,$3)),''[]''::jsonb) from (select doc from public.store_gamers_documents where collection=$1 and public.sg_match(doc,$2) order by '||ord||'id limit $4 offset $5) q' into result using p_collection,f,p,lim,offst;
  return result;
 elsif p_op='count' then
  return to_jsonb((select count(*) from public.store_gamers_documents where collection=p_collection and public.sg_match(doc,f)));
 elsif p_op='distinct' then
  return coalesce((select jsonb_agg(distinct doc#>string_to_array(p_args->>'key','.')) from public.store_gamers_documents where collection=p_collection and public.sg_match(doc,f)),'[]');
 end if;
 -- All writes to each collection are transactionally serialized, including conditional group mutations and upserts.
 perform pg_advisory_xact_lock(hashtext('store_gamers:'||case when p_collection in ('categories','listings') then 'catalog' else p_collection end)::bigint);
 if p_op='throttle' then
  t:=p_args->>'key'; epoch:=(extract(epoch from clock_timestamp())*1000)::bigint;
  select doc into d from public.store_gamers_documents where collection=p_collection and id=t;
  until_ms:=coalesce((d->>'until')::bigint,0); hits:=coalesce((d->>'hits')::int,0);
  if until_ms<=epoch then until_ms:=epoch+(p_args->>'ms')::bigint; hits:=0; end if;
  hits:=hits+1;
  insert into public.store_gamers_documents(collection,id,doc) values(p_collection,t,jsonb_build_object('_id',t,'until',until_ms,'hits',hits)) on conflict(collection,id) do update set doc=excluded.doc;
  return to_jsonb(hits<=(p_args->>'max')::int);
 elsif p_op='insert' then
  d:=p_args->'doc'; insert into public.store_gamers_documents(collection,id,doc) values(p_collection,d->>'_id',d); return jsonb_build_object('insertedId',d->>'_id');
 elsif p_op not in ('update','updateMany','findOneAndUpdate','delete','deleteMany') then raise exception 'Unsupported operation'; end if;
 for r in select id,doc from public.store_gamers_documents where collection=p_collection and public.sg_match(doc,f) order by id loop
  n:=n+1;
  if p_op in ('delete','deleteMany') then delete from public.store_gamers_documents where collection=p_collection and id=r.id;
  else
   newdoc:=public.sg_apply(r.doc,u,false);
   if newdoc<>r.doc then update public.store_gamers_documents set doc=newdoc where collection=p_collection and id=r.id; changed:=changed+1; end if;
   if p_op='findOneAndUpdate' then return public.sg_project(newdoc,p); end if;
  end if;
  if p_op not in ('updateMany','deleteMany') then exit; end if;
 end loop;
 if n=0 and coalesce((p_args->>'upsert')::boolean,false) then
  d:='{}'; for k,v in select key,value from jsonb_each(f) loop if left(k,1)<>'$' and jsonb_typeof(v)<>'object' then d:=d||jsonb_build_object(k,v); end if; end loop;
  newdoc:=public.sg_apply(d,u,true);
  insert into public.store_gamers_documents(collection,id,doc) values(p_collection,newdoc->>'_id',newdoc);
  if p_op='findOneAndUpdate' then return public.sg_project(newdoc,p); end if;
  return jsonb_build_object('matchedCount',0,'modifiedCount',0,'upsertedCount',1,'upsertedId',newdoc->>'_id');
 end if;
 if p_op='findOneAndUpdate' then return 'null'::jsonb; end if;
 if p_op in ('delete','deleteMany') then return jsonb_build_object('deletedCount',n); end if;
 return jsonb_build_object('matchedCount',n,'modifiedCount',changed,'upsertedCount',0);
end $$;
revoke all on function public.sg_eq(jsonb,jsonb), public.sg_match(jsonb,jsonb), public.sg_project(jsonb,jsonb), public.sg_apply(jsonb,jsonb,boolean), public.sg_catalog_guard(), public.store_gamers_rpc(text,text,jsonb) from public,anon,authenticated;
grant execute on function public.sg_eq(jsonb,jsonb), public.sg_match(jsonb,jsonb), public.sg_project(jsonb,jsonb), public.sg_apply(jsonb,jsonb,boolean), public.sg_catalog_guard(), public.store_gamers_rpc(text,text,jsonb) to service_role;
notify pgrst,'reload schema';
commit;
