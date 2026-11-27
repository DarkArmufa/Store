-- Optional: run in SQL Editor AFTER schema.sql. Uses a transaction and rolls back.
begin;
do $$
declare uid text:='sg-test-'||gen_random_uuid()::text; rid text:='sg-room-'||gen_random_uuid()::text; x jsonb;
begin
 if not public.sg_match('{"members":["a","b"],"active":true}'::jsonb,'{"members":"b","active":true}'::jsonb) then raise exception 'membership failed'; end if;
 if public.sg_match('{"members":["a"]}'::jsonb,'{"members":"b"}'::jsonb) then raise exception 'private group leak'; end if;
 if not public.sg_match('{"searchNames":["Foo","Bar"]}'::jsonb,'{"searchNames":{"$regex":"foo","$options":"i"}}'::jsonb) then raise exception 'regex failed'; end if;
 if not public.sg_match('{}'::jsonb,'{"deleted":{"$ne":true}}'::jsonb) then raise exception 'missing field failed'; end if;
 x:=public.sg_project('{"_id":"a","avatar":{"version":"v","data":"private"},"hash":"secret"}'::jsonb,'{"avatar.version":1}'::jsonb);
 if x <> '{"_id":"a","avatar":{"version":"v"}}'::jsonb then raise exception 'projection failed'; end if;
 perform public.store_gamers_rpc('insert','rooms',jsonb_build_object('doc',jsonb_build_object('_id',rid,'ownerId',uid,'members',jsonb_build_array(uid,'b'),'groupAdminIds',jsonb_build_array('b'),'active',true,'type','group')));
 x:=public.store_gamers_rpc('findOneAndUpdate','rooms',jsonb_build_object('filter',jsonb_build_object('_id',rid,'ownerId',uid,'members','b'),'update','{"$set":{"ownerId":"b"},"$pull":{"groupAdminIds":"b"}}'::jsonb));
 if x->>'ownerId'<>'b' or x->'groupAdminIds'<>'[]'::jsonb then raise exception 'transfer failed'; end if;
 x:=public.store_gamers_rpc('update','rooms',jsonb_build_object('filter',jsonb_build_object('_id',rid,'ownerId',uid),'update','{"$pull":{"members":"b"}}'::jsonb));
 if x->>'matchedCount'<>'0' then raise exception 'old owner write was allowed'; end if;
 x:=public.store_gamers_rpc('find','rooms',jsonb_build_object('filter',jsonb_build_object('_id',rid),'projection','{"ownerId":1}'::jsonb,'sort','{"_id":-1}'::jsonb,'sortKeys','["_id"]'::jsonb,'limit',1));
 if x->0->>'ownerId'<>'b' then raise exception 'find failed'; end if;
 raise notice 'Store Gamers SQL check passed';
end $$;
rollback;
