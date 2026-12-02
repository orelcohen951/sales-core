-- Sample data only (fake names). Never real clients.
insert into auth.users(id, email) values
 ('00000000-0000-0000-0000-00000000000a','admin@example.test'),
 ('00000000-0000-0000-0000-00000000000b','manager@example.test'),
 ('00000000-0000-0000-0000-00000000000c','sales1@example.test'),
 ('00000000-0000-0000-0000-00000000000d','sales2@example.test'),
 ('00000000-0000-0000-0000-00000000000e','coord@example.test'),
 ('00000000-0000-0000-0000-00000000000f','finance@example.test'),
 ('00000000-0000-0000-0000-000000000010','left@example.test');

insert into public.profiles(id, full_name, role, active) values
 ('00000000-0000-0000-0000-00000000000a','Admin Test','admin',true),
 ('00000000-0000-0000-0000-00000000000b','Manager Test','manager',true),
 ('00000000-0000-0000-0000-00000000000c','Sales One','sales',true),
 ('00000000-0000-0000-0000-00000000000d','Sales Two','sales',true),
 ('00000000-0000-0000-0000-00000000000e','Coordinator','coordinator',true),
 ('00000000-0000-0000-0000-00000000000f','Finance','finance',true),
 ('00000000-0000-0000-0000-000000000010','Former Employee','sales',false)
on conflict (id) do update set full_name = excluded.full_name, role = excluded.role, active = excluded.active;

insert into public.clients(id, fireberry_id, owner_id, full_name, phone) values
 ('10000000-0000-0000-0000-000000000001','FB-1','00000000-0000-0000-0000-00000000000c','Client A (sales1)','050-0000001'),
 ('10000000-0000-0000-0000-000000000002','FB-2','00000000-0000-0000-0000-00000000000d','Client B (sales2)','050-0000002'),
 ('10000000-0000-0000-0000-000000000003','FB-3','00000000-0000-0000-0000-00000000000d','Client C (sales2, coord meeting)','050-0000003'),
 ('10000000-0000-0000-0000-000000000004','FB-4','00000000-0000-0000-0000-000000000010','Client D (former employee)','050-0000004');

insert into public.client_financials(client_id, monthly_income, equity) values
 ('10000000-0000-0000-0000-000000000001', 25000, 400000),
 ('10000000-0000-0000-0000-000000000003', 18000, 250000);

insert into public.meetings(fireberry_id, client_id, owner_id, status) values
 ('FBM-1','10000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-00000000000e','נקבעה');

insert into public.deals(fireberry_id, client_id, owner_id, product, amount, status) values
 ('FBD-1','10000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-00000000000d','מקדמה',5770,'שולם');

-- ---- app port (0004): personas + sample leads/state. Sample data only.
update public.profiles set app_users = '{orel}'   where id = '00000000-0000-0000-0000-00000000000b';
update public.profiles set app_users = '{dana}'   where id = '00000000-0000-0000-0000-00000000000c';
update public.profiles set app_users = '{michal,omer}' where id = '00000000-0000-0000-0000-00000000000d';
update public.profiles set app_users = '{shiran}' where id = '00000000-0000-0000-0000-00000000000e';
update public.profiles set app_users = '{yossi}'  where id = '00000000-0000-0000-0000-00000000000f';
insert into public.app_leads(id, data) values
 ('LA', '{"id":"LA","name":"Lead A","rep":"dana","coord":"shiran","stage":"new"}'),
 ('LB', '{"id":"LB","name":"Lead B","rep":"yossi","coord":"shiran","stage":"contact"}'),
 ('LC', '{"id":"LC","name":"Lead C","rep":"dana","coord":"shiran","stage":"meeting"}'),
 ('LD', '{"id":"LD","name":"Lead D","rep":"or","coord":"orel","stage":"new","fp":{"x":1}}'),
 ('LE', '{"id":"LE","name":"Lead E","rep":"michal","coord":"omer","stage":"contact"}')
on conflict (id) do nothing;
insert into public.app_state(key, data) values ('pay','{"coord":{"hourly":45}}'), ('cal','[]'), ('pj','{"projects":[{"id":"kg1"},{"id":"p2"}]}') on conflict (key) do nothing;
