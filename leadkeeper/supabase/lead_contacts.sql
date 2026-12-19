-- Optional customer contact information for LeadKeeper.
-- Existing records remain unchanged; ownership and subscription policies are not modified.
begin;
alter table public.leads
  add column if not exists customer_phone varchar(40),
  add column if not exists customer_email varchar(254),
  add column if not exists project_address varchar(300),
  add column if not exists preferred_contact_method text
    check (preferred_contact_method in ('phone','text','email'));
commit;
notify pgrst, 'reload schema';
