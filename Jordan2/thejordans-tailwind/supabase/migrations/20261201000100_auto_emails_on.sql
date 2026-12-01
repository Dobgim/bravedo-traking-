-- Automatic emails on by default: creating a shipment or changing its status
-- (e.g. to On Hold) emails the sender and receiver straight away. The admin
-- can still turn this off in Settings and write each email by hand.
alter table public.settings alter column auto_emails set default true;
update public.settings set auto_emails = true where id = 1;
