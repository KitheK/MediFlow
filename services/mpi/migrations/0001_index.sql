create table mpi.people (national_id uuid primary key);

create table mpi.records (
    patient_id uuid primary key,
    region text not null,
    national_id uuid not null references mpi.people (national_id),
    version int not null,
    given_name text not null,
    family_name text not null,
    birth_date date not null,
    address text not null
);

create index records_by_person on mpi.records (national_id);
create index records_by_birth_year on mpi.records ((extract(year from birth_date)));
create index records_by_family_name on mpi.records (lower(family_name));

create table mpi.matches (
    seq bigint generated always as identity unique,
    id uuid primary key,
    version int not null default 1,
    status text not null check (status in ('proposed', 'joined', 'rejected', 'undone')),
    first_patient_id uuid not null references mpi.records (patient_id),
    second_patient_id uuid not null references mpi.records (patient_id),
    score double precision not null check (score between 0 and 1),
    decided_by uuid,
    decided_at timestamptz,
    moved uuid[] not null default '{}',
    previous_national_id uuid,
    check (first_patient_id < second_patient_id),
    unique (first_patient_id, second_patient_id)
);

create table mpi.seen_events (event_id uuid primary key);
