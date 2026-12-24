\set ON_ERROR_STOP 1
create or replace function t_expect_error(sql text, what text) returns void language plpgsql as $$
begin
  begin execute sql; exception when others then return; end;
  raise exception 'EXPECTED ERROR BUT IT WORKED: %', what;
end $$;
grant execute on function t_expect_error(text, text) to anon, authenticated;

insert into auth.users (id, email) values ('11111111-1111-1111-1111-111111111111', 'a@x.com'), ('22222222-2222-2222-2222-222222222222', 'b@x.com');
do $$ begin assert (select count(*) from profiles) = 2, 'profiles created on sign-up'; end $$;

-- user A
set role authenticated;
select null from set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', false);
insert into search_folders (user_id, name) values (auth.uid(), 'عمل');
insert into saved_searches (user_id, name, params, folder_id) values (auth.uid(), 'بحث 1', '{"q":"محاسبة"}', (select id from search_folders limit 1));
insert into search_history (user_id, params) values (auth.uid(), '{"q":"محاسبة"}');
insert into favorite_results (user_id, url, title) values (auth.uid(), 'https://example.com', 'Example');
insert into user_preferences (user_id, prefs) values (auth.uid(), '{"lang":"ar"}');
select t_expect_error($q$insert into saved_searches (user_id, name, params) values ('22222222-2222-2222-2222-222222222222', 'x', '{"q":"x"}')$q$, 'insert a row for another user');
select t_expect_error($q$insert into favorite_results (user_id, url) values (auth.uid(), 'javascript:alert(1)')$q$, 'non-web url');
select t_expect_error($q$insert into saved_searches (user_id, name, params) values (auth.uid(), 'x', '"text"')$q$, 'params must be an object with q');

-- user B sees nothing of A, cannot change or delete A, cannot use A's folder
select null from set_config('request.jwt.claim.sub', '22222222-2222-2222-2222-222222222222', false);
do $$ begin
  assert (select count(*) from saved_searches) = 0, 'B sees A saved';
  assert (select count(*) from search_history) = 0, 'B sees A history';
  assert (select count(*) from favorite_results) = 0, 'B sees A favorites';
  assert (select count(*) from search_folders) = 0, 'B sees A folders';
  assert (select count(*) from user_preferences) = 0, 'B sees A prefs';
  assert (select count(*) from profiles) = 1, 'B sees only own profile';
end $$;
update saved_searches set name = 'hacked';
delete from search_history;
reset role;
do $$ begin
  assert (select name from saved_searches) = 'بحث 1', 'B changed A';
  assert (select count(*) from search_history) = 1, 'B deleted A history';
end $$;
do $$ declare fid uuid; begin
  select id into fid from search_folders limit 1;
  perform set_config('request.jwt.claim.sub', '22222222-2222-2222-2222-222222222222', false);
  begin
    set local role authenticated;
    insert into saved_searches (user_id, name, params, folder_id) values (auth.uid(), 'x', '{"q":"x"}', fid);
    raise exception 'B used A folder id';
  exception when others then
    if sqlerrm = 'B used A folder id' then raise; end if;
  end;
end $$;

-- signed-out visitor: nothing
set role anon;
select t_expect_error('select count(*) from saved_searches', 'anon reads saved');
select t_expect_error('select count(*) from profiles', 'anon reads profiles');
reset role;

-- A deletes own account: all A data goes, B stays
set role authenticated;
select null from set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', false);
select delete_my_account();
reset role;
do $$ begin
  assert (select count(*) from auth.users) = 1, 'A user removed';
  assert (select count(*) from saved_searches) = 0 and (select count(*) from search_history) = 0
     and (select count(*) from favorite_results) = 0 and (select count(*) from search_folders) = 0
     and (select count(*) from user_preferences) = 0 and (select count(*) from profiles) = 1, 'A data cascaded';
end $$;
set role anon;
select null from set_config('request.jwt.claim.sub', '', false);
select t_expect_error('select delete_my_account()', 'anon deletes account');
reset role;
\echo ALL OMNISEARCH DB TESTS PASSED
