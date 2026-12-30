create index patients_last_name_search on patients.patients (lower(last_name) text_pattern_ops);
create index patients_first_name_search on patients.patients (lower(first_name) text_pattern_ops);
create index patients_birth_date_search on patients.patients (birth_date);
