create table audit.entries (
    position bigint generated always as identity primary key,
    id uuid not null unique,
    at timestamptz not null default now(),
    person uuid not null,
    role text not null,
    hospital uuid,
    action text not null check (action in ('viewed', 'created', 'changed', 'archived', 'refused')),
    part text not null,
    record uuid not null,
    patient uuid,
    fields text[] not null default '{}',
    reason text,
    emergency_reason text
);

create index entries_by_record on audit.entries (record, position desc);

create function audit.keep_entries() returns trigger language plpgsql as $$
begin
    raise exception 'the history cannot be changed or removed';
end;
$$;

create trigger entries_are_kept before update or delete on audit.entries
    for each row execute function audit.keep_entries();

create trigger entries_are_kept_on_truncate before truncate on audit.entries
    for each statement execute function audit.keep_entries();
