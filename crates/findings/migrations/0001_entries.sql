create table findings.entries (
    id uuid primary key,
    patient_id uuid not null references patients.patients (id),
    version integer not null default 1 check (version >= 1),
    kind text not null check (kind in ('condition', 'procedure', 'vaccination', 'test_request', 'test_result')),
    code_system text not null,
    code_value text not null,
    name text not null,
    on_date date not null,
    author_id uuid not null,
    source_type text not null check (source_type in ('staff', 'patient', 'laboratory', 'import', 'other')),
    source_name text,
    status text not null default 'active' check (status in ('active', 'resolved', 'entered_in_error')),
    severity text check (severity in ('mild', 'moderate', 'severe')),
    notes text,
    request_id uuid references findings.entries (id),
    value text,
    unit text,
    normal_range text,
    created_at timestamptz not null default now(),
    changed_at timestamptz not null default now()
);
create index findings_entries_by_patient on findings.entries (patient_id, kind, id desc);
