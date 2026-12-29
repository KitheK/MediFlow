import { useCallback, useEffect, useState } from 'react';
import type { createApiClient } from 'api-client';
import { Button, Checkbox, SelectField, TextField } from 'ui/forms';
import { DataTable, Heading, StatusLabel } from 'ui/data';
import { Toaster, notify } from 'ui/overlays';
import { allPages } from '../admissions/paging';
import { canEditPeople, departmentTypes, filterByJob, jobLabel, jobs } from './roles';

type Client = ReturnType<typeof createApiClient>;
type Props = { client: Client; hospitalId: string; role: string };

type Department = { id: string; name: string; department_type: string; total_beds: number; available_beds: number };
type Member = {
  id: string; version: number; department_id: string; employee_code: string; first_name: string; last_name: string;
  role: string; specialization: string | null; hire_date: string; is_active: boolean;
};

const failure = (error: unknown, fallback: string) => (error as { message?: string } | undefined)?.message ?? fallback;

export function PeopleScreen({ client, hospitalId, role }: Props) {
  const path = { hospital_id: hospitalId };
  const editable = canEditPeople(role);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [staff, setStaff] = useState<Member[]>([]);
  const [failed, setFailed] = useState(false);
  const [job, setJob] = useState('');
  const [deptName, setDeptName] = useState('');
  const [deptType, setDeptType] = useState('');
  const [deptError, setDeptError] = useState('');
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<Member | null>(null);
  const [form, setForm] = useState({ code: '', first: '', last: '', job: '', department: '', specialization: '', hired: '', active: true });
  const [formError, setFormError] = useState('');

  const load = useCallback(async () => {
    let deptItems: Department[] | null | undefined;
    let staffItems: Member[] | null | undefined;
    try {
      [deptItems, staffItems] = await Promise.all([
        allPages<Department>(async (after) => (await client.GET('/hospitals/{hospital_id}/departments', { params: { path: { hospital_id: hospitalId }, query: { after } } })).data as never),
        allPages<Member>(async (after) => (await client.GET('/hospitals/{hospital_id}/staff', { params: { path: { hospital_id: hospitalId }, query: { after } } })).data as never),
      ]);
    } catch {
      deptItems = null;
    }
    if (!deptItems || !staffItems) {
      setFailed(true);
      return;
    }
    setFailed(false);
    setDepartments(deptItems);
    setStaff(staffItems);
  }, [client, hospitalId]);

  useEffect(() => {
    void load();
  }, [load]);

  const departmentName = (id: string) => departments.find((d) => d.id === id)?.name ?? 'Unknown department';
  const set = (key: keyof typeof form, value: string | boolean) => setForm((old) => ({ ...old, [key]: value }));

  const addDepartment = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!deptName.trim() || !deptType) {
      setDeptError('Give the department a name and a type.');
      return;
    }
    const { response, error } = await client.POST('/hospitals/{hospital_id}/departments', {
      params: { path },
      body: { name: deptName.trim(), department_type: deptType as never },
    });
    if (response.ok) {
      setDeptError('');
      setDeptName('');
      setDeptType('');
      notify.success('Department added.');
    } else setDeptError(failure(error, 'The department could not be added.'));
    await load();
  };

  const openAdd = () => {
    setEditing(null);
    setForm({ code: '', first: '', last: '', job: '', department: '', specialization: '', hired: '', active: true });
    setFormError('');
    setAdding(true);
  };

  const openEdit = (member: Member) => {
    setAdding(false);
    setForm({
      code: member.employee_code, first: member.first_name, last: member.last_name, job: member.role,
      department: member.department_id, specialization: member.specialization ?? '', hired: member.hire_date, active: member.is_active,
    });
    setFormError('');
    setEditing(member);
  };

  const closeForm = () => {
    setAdding(false);
    setEditing(null);
  };

  const saveStaff = async (event: React.FormEvent) => {
    event.preventDefault();
    const specialization = form.specialization.trim() || null;
    if (!form.job || !form.department) {
      setFormError('Choose a job and a department.');
      return;
    }
    let ok: boolean;
    let error: unknown;
    if (editing) {
      const result = await client.PATCH('/hospitals/{hospital_id}/staff/{staff_id}', {
        params: { path: { hospital_id: hospitalId, staff_id: editing.id } },
        body: { version: editing.version, role: form.job as never, department_id: form.department, specialization, is_active: form.active },
      });
      ok = result.response.ok;
      error = result.error;
    } else {
      if (!form.code.trim() || !form.first.trim() || !form.last.trim() || !form.hired) {
        setFormError('Fill in the code, both names and the hire date.');
        return;
      }
      const result = await client.POST('/hospitals/{hospital_id}/staff', {
        params: { path },
        body: {
          department_id: form.department, employee_code: form.code.trim(), first_name: form.first.trim(),
          last_name: form.last.trim(), role: form.job as never, specialization, hire_date: form.hired,
        },
      });
      ok = result.response.ok;
      error = result.error;
    }
    if (ok) {
      notify.success(editing ? 'Staff member saved.' : 'Staff member added.');
      closeForm();
    } else setFormError(failure(error, 'The staff member could not be saved.'));
    await load();
  };

  if (failed) return <p role="alert">Staff and departments could not be loaded. Try again in a moment.</p>;

  const shown = filterByJob(staff, job);
  const formOpen = adding || editing !== null;

  return (
    <div>
      <Toaster />
      <Heading level={1}>Staff and departments</Heading>

      <section aria-labelledby="staff-heading">
        <Heading level={2} id="staff-heading">Staff</Heading>
        <SelectField
          label="Filter by job"
          placeholder="All jobs"
          value={job}
          onChange={(e) => setJob(e.target.value)}
          options={[...jobs]}
        />
        {editable && !formOpen && <Button onClick={openAdd}>Add staff member</Button>}
        {editable && formOpen && (
          <form onSubmit={saveStaff} noValidate aria-label={editing ? 'Edit staff member' : 'Add staff member'}>
            {editing ? (
              <p>{`${editing.first_name} ${editing.last_name} (${editing.employee_code})`}</p>
            ) : (
              <>
                <TextField label="Employee code" value={form.code} onChange={(e) => set('code', e.target.value)} />
                <TextField label="First name" value={form.first} onChange={(e) => set('first', e.target.value)} />
                <TextField label="Last name" value={form.last} onChange={(e) => set('last', e.target.value)} />
                <TextField label="Hire date" type="date" value={form.hired} onChange={(e) => set('hired', e.target.value)} />
              </>
            )}
            <SelectField label="Job" placeholder="Choose a job" value={form.job} onChange={(e) => set('job', e.target.value)} options={[...jobs]} />
            <SelectField
              label="Department"
              placeholder="Choose a department"
              value={form.department}
              onChange={(e) => set('department', e.target.value)}
              options={departments.map((d) => ({ value: d.id, label: d.name }))}
              error={formError || undefined}
            />
            <TextField label="Specialization" value={form.specialization} onChange={(e) => set('specialization', e.target.value)} />
            {editing && <Checkbox label="Currently working" checked={form.active} onChange={(e) => set('active', e.target.checked)} />}
            <Button variant="primary" type="submit">{editing ? 'Save changes' : 'Add'}</Button>
            <Button onClick={closeForm}>Cancel</Button>
          </form>
        )}
        <DataTable
          caption="Staff"
          rowHeader="name"
          rowKey={(member) => member.id}
          rows={shown}
          emptyTitle="No staff found"
          columns={[
            { key: 'name', header: 'Name', render: (m) => `${m.last_name}, ${m.first_name}`, sortValue: (m) => `${m.last_name} ${m.first_name}` },
            { key: 'job', header: 'Job', render: (m) => jobLabel(m.role), sortValue: (m) => m.role },
            { key: 'specialization', header: 'Specialization', render: (m) => m.specialization ?? 'None', sortValue: (m) => m.specialization ?? '' },
            { key: 'department', header: 'Department', render: (m) => departmentName(m.department_id), sortValue: (m) => departmentName(m.department_id) },
            {
              key: 'status',
              header: 'Status',
              render: (m) => <StatusLabel kind={m.is_active ? 'done' : 'attention'}>{m.is_active ? 'Working' : 'Not working'}</StatusLabel>,
            },
            ...(editable
              ? [{ key: 'action', header: 'Action', render: (m: Member) => <Button onClick={() => openEdit(m)}>{`Edit ${m.first_name} ${m.last_name}`}</Button> }]
              : []),
          ]}
        />
      </section>

      <section aria-labelledby="departments-heading">
        <Heading level={2} id="departments-heading">Departments</Heading>
        {editable && (
          <form onSubmit={addDepartment} noValidate aria-label="Add department">
            <TextField label="Department name" value={deptName} onChange={(e) => setDeptName(e.target.value)} />
            <SelectField
              label="Department type"
              placeholder="Choose a type"
              value={deptType}
              onChange={(e) => setDeptType(e.target.value)}
              options={departmentTypes}
              error={deptError || undefined}
            />
            <Button variant="primary" type="submit">Add department</Button>
          </form>
        )}
        <DataTable
          caption="Departments"
          rowHeader="name"
          rowKey={(d) => d.id}
          rows={departments}
          emptyTitle="No departments"
          columns={[
            { key: 'name', header: 'Name', render: (d) => d.name, sortValue: (d) => d.name },
            { key: 'type', header: 'Type', render: (d) => departmentTypes.find((t) => t.value === d.department_type)?.label ?? d.department_type, sortValue: (d) => d.department_type },
            { key: 'beds', header: 'Free beds', render: (d) => `${d.available_beds} of ${d.total_beds}`, sortValue: (d) => d.available_beds },
          ]}
        />
      </section>
    </div>
  );
}
