create table patients.contacts (
    id uuid primary key,
    patient_id uuid not null references patients.patients (id),
    version integer not null default 1 check (version >= 1),
    name text not null,
    relationship text not null,
    phone text,
    email text,
    emergency boolean not null default false,
    created_at timestamptz not null default now(),
    changed_at timestamptz not null default now()
);
create index patients_contacts_by_patient on patients.contacts (patient_id, id);
