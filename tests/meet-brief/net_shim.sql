create schema if not exists net;
create table if not exists net.calls(id serial, url text, at timestamptz default now());
create or replace function net.http_post(url text, headers jsonb, body jsonb, timeout_milliseconds int) returns bigint language sql as $$ insert into net.calls(url) values (url) returning id::bigint $$;
