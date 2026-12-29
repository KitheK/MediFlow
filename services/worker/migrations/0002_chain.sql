create table worker.chain (
    position bigint primary key,
    hash bytea not null check (octet_length(hash) = 32)
);
