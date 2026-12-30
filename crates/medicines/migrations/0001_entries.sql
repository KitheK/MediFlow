create table medicines.entries (
    id uuid primary key,
    patient_id uuid not null references patients.patients (id),
    kind text not null check (kind in ('allergy', 'medicine', 'safety_note')),
    version integer not null default 1 check (version >= 1),
    code jsonb not null,
    name text not null,
    on_date date not null,
    author_id uuid not null,
    source jsonb not null,
    status text not null check (status in ('active', 'resolved', 'entered_in_error')),
    severity text,
    dose text,
    notes text,
    created_at timestamptz not null default now(),
    changed_at timestamptz not null default now()
);
create index medicines_entries_by_patient on medicines.entries (patient_id, kind, id);
