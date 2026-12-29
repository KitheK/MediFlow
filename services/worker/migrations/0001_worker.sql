create table worker.cursor (
    only_row boolean primary key default true check (only_row),
    transaction bigint not null,
    position bigint not null
);

insert into worker.cursor (transaction, position) values (0, 0);

create table worker.deliveries (
    event_id uuid not null,
    target text not null,
    at timestamptz not null default now(),
    primary key (event_id, target)
);
