create table medicines.entry_versions (
    entry_id uuid not null references medicines.entries (id),
    version integer not null check (version >= 1),
    snapshot jsonb not null,
    changed_by uuid not null,
    saved_at timestamptz not null default now(),
    primary key (entry_id, version)
);
insert into medicines.entry_versions (entry_id, version, snapshot, changed_by)
select id, version, to_jsonb(e), author_id from medicines.entries e;
