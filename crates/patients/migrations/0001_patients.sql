create table patients.patients (
    id uuid primary key,
    version integer not null default 1 check (version >= 1),
    first_name text not null,
    last_name text not null,
    birth_date date not null,
    sex text not null check (sex in ('female', 'male', 'other', 'unknown')),
    phone text,
    email text,
    address text,
    insurance_provider text,
    insurance_number text,
    medical_record_number text unique,
    archived boolean not null default false,
    created_at timestamptz not null default now(),
    changed_at timestamptz not null default now()
);
