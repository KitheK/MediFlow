create table platform.events (
    position bigint generated always as identity primary key,
    transaction xid8 not null default pg_current_xact_id(),
    id uuid not null unique,
    kind text not null,
    subject uuid not null,
    at timestamptz not null,
    data jsonb not null
);

create index events_in_order on platform.events (transaction, position);
