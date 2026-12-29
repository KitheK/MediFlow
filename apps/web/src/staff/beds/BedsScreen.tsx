import { useCallback, useEffect, useState } from 'react';
import type { createApiClient } from 'api-client';
import { Button, SelectField, TextField } from 'ui/forms';
import { DataTable, Heading, StatusLabel } from 'ui/data';
import { Toaster, notify } from 'ui/overlays';
import { allPages } from '../admissions/paging';
import { bedCounts, canEditBeds, equipmentStatuses } from './roles';

type Client = ReturnType<typeof createApiClient>;
type Props = { client: Client; hospitalId: string; role: string };

type Department = { id: string; name: string };
type Bed = { id: string; version: number; department_id: string; bed_number: string; status: 'available' | 'occupied' | 'maintenance' };
type Equipment = { id: string; version: number; department_id: string; name: string; equipment_type: string; status: string };

const bedKind = { available: 'done', occupied: 'waiting', maintenance: 'attention' } as const;
const bedWord = { available: 'Free', occupied: 'Taken', maintenance: 'Maintenance' } as const;
const equipmentKind: Record<string, 'done' | 'waiting' | 'attention'> = { available: 'done', in_use: 'waiting', maintenance: 'attention', retired: 'attention' };
const equipmentWord = (status: string) => equipmentStatuses.find((s) => s.value === status)?.label ?? status;

const failure = (error: unknown, fallback: string) => (error as { message?: string } | undefined)?.message ?? fallback;

export function BedsScreen({ client, hospitalId, role }: Props) {
  const path = { hospital_id: hospitalId };
  const editable = canEditBeds(role);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [beds, setBeds] = useState<Bed[]>([]);
  const [equipment, setEquipment] = useState<Equipment[]>([]);
  const [failed, setFailed] = useState(false);
  const [bedNumber, setBedNumber] = useState('');
  const [bedDepartment, setBedDepartment] = useState('');
  const [bedError, setBedError] = useState('');
  const [gearName, setGearName] = useState('');
  const [gearType, setGearType] = useState('');
  const [gearDepartment, setGearDepartment] = useState('');
  const [gearError, setGearError] = useState('');
  const [editing, setEditing] = useState<Equipment | null>(null);
  const [editStatus, setEditStatus] = useState('');
  const [editDepartment, setEditDepartment] = useState('');
  const [editError, setEditError] = useState('');

  const load = useCallback(async () => {
    let items: [Department[] | undefined, Bed[] | undefined, Equipment[] | undefined] | null;
    try {
      items = await Promise.all([
        allPages<Department>(async (after) => (await client.GET('/hospitals/{hospital_id}/departments', { params: { path: { hospital_id: hospitalId }, query: { after } } })).data as never),
        allPages<Bed>(async (after) => (await client.GET('/hospitals/{hospital_id}/beds', { params: { path: { hospital_id: hospitalId }, query: { after } } })).data as never),
        allPages<Equipment>(async (after) => (await client.GET('/hospitals/{hospital_id}/equipment', { params: { path: { hospital_id: hospitalId }, query: { after } } })).data as never),
      ]);
    } catch {
      items = null;
    }
    if (!items || !items[0] || !items[1] || !items[2]) {
      setFailed(true);
      return;
    }
    setFailed(false);
    setDepartments(items[0]);
    setBeds(items[1]);
    setEquipment(items[2]);
  }, [client, hospitalId]);

  useEffect(() => {
    void load();
  }, [load]);

  const departmentName = (id: string) => departments.find((d) => d.id === id)?.name ?? 'Unknown department';
  const departmentOptions = departments.map((d) => ({ value: d.id, label: d.name }));

  const addBed = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!bedNumber.trim() || !bedDepartment) {
      setBedError('Give the bed a number and a department.');
      return;
    }
    const { response, error } = await client.POST('/hospitals/{hospital_id}/beds', {
      params: { path },
      body: { department_id: bedDepartment, bed_number: bedNumber.trim() },
    });
    if (response.ok) {
      setBedError('');
      setBedNumber('');
      notify.success('Bed added.');
    } else setBedError(failure(error, 'The bed could not be added.'));
    await load();
  };

  const changeBed = async (bed: Bed) => {
    const status = bed.status === 'maintenance' ? 'available' : 'maintenance';
    const { response, error } = await client.PATCH('/hospitals/{hospital_id}/beds/{bed_id}', {
      params: { path: { hospital_id: hospitalId, bed_id: bed.id } },
      body: { version: bed.version, status },
    });
    if (response.ok) notify.success(status === 'available' ? 'Bed is free again.' : 'Bed taken out of service.');
    else notify.error(failure(error, 'The bed could not be changed.'));
    await load();
  };

  const addEquipment = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!gearName.trim() || !gearType.trim() || !gearDepartment) {
      setGearError('Give the equipment a name, a type and a department.');
      return;
    }
    const { response, error } = await client.POST('/hospitals/{hospital_id}/equipment', {
      params: { path },
      body: { department_id: gearDepartment, name: gearName.trim(), equipment_type: gearType.trim() },
    });
    if (response.ok) {
      setGearError('');
      setGearName('');
      setGearType('');
      notify.success('Equipment added.');
    } else setGearError(failure(error, 'The equipment could not be added.'));
    await load();
  };

  const openEdit = (item: Equipment) => {
    setEditing(item);
    setEditStatus(item.status);
    setEditDepartment(item.department_id);
    setEditError('');
  };

  const saveEquipment = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!editing) return;
    const { response, error } = await client.PATCH('/hospitals/{hospital_id}/equipment/{equipment_id}', {
      params: { path: { hospital_id: hospitalId, equipment_id: editing.id } },
      body: { version: editing.version, status: editStatus as never, department_id: editDepartment },
    });
    if (response.ok) {
      notify.success('Equipment saved.');
      setEditing(null);
    } else setEditError(failure(error, 'The equipment could not be saved.'));
    await load();
  };

  if (failed) return <p role="alert">Beds and equipment could not be loaded. Try again in a moment.</p>;

  const counts = bedCounts(beds);

  return (
    <div>
      <Toaster />
      <Heading level={1}>Beds and equipment</Heading>

      <section aria-labelledby="beds-heading">
        <Heading level={2} id="beds-heading">Beds</Heading>
        <p>{`${counts.total} beds: ${counts.available} free, ${counts.occupied} taken, ${counts.maintenance} in maintenance.`}</p>
        {editable && (
          <form onSubmit={addBed} noValidate aria-label="Add bed">
            <TextField label="Bed number" value={bedNumber} onChange={(e) => setBedNumber(e.target.value)} />
            <SelectField
              label="Bed department"
              placeholder="Choose a department"
              value={bedDepartment}
              onChange={(e) => setBedDepartment(e.target.value)}
              options={departmentOptions}
              error={bedError || undefined}
            />
            <Button variant="primary" type="submit">Add bed</Button>
          </form>
        )}
        <DataTable
          caption="Beds"
          rowHeader="number"
          rowKey={(b) => b.id}
          rows={beds}
          emptyTitle="No beds"
          columns={[
            { key: 'number', header: 'Bed', render: (b) => b.bed_number, sortValue: (b) => b.bed_number },
            { key: 'department', header: 'Department', render: (b) => departmentName(b.department_id), sortValue: (b) => departmentName(b.department_id) },
            { key: 'status', header: 'Status', render: (b) => <StatusLabel kind={bedKind[b.status]}>{bedWord[b.status]}</StatusLabel>, sortValue: (b) => b.status },
            ...(editable
              ? [{
                  key: 'action',
                  header: 'Action',
                  render: (b: Bed) =>
                    b.status === 'occupied' ? 'In use by a patient' : (
                      <Button onClick={() => changeBed(b)}>
                        {b.status === 'maintenance' ? `Make bed ${b.bed_number} free` : `Take bed ${b.bed_number} out of service`}
                      </Button>
                    ),
                }]
              : []),
          ]}
        />
      </section>

      <section aria-labelledby="equipment-heading">
        <Heading level={2} id="equipment-heading">Equipment</Heading>
        {editable && (
          <form onSubmit={addEquipment} noValidate aria-label="Add equipment">
            <TextField label="Equipment name" value={gearName} onChange={(e) => setGearName(e.target.value)} />
            <TextField label="Equipment type" value={gearType} onChange={(e) => setGearType(e.target.value)} />
            <SelectField
              label="Equipment department"
              placeholder="Choose a department"
              value={gearDepartment}
              onChange={(e) => setGearDepartment(e.target.value)}
              options={departmentOptions}
              error={gearError || undefined}
            />
            <Button variant="primary" type="submit">Add equipment</Button>
          </form>
        )}
        {editable && editing && (
          <form onSubmit={saveEquipment} noValidate aria-label="Edit equipment">
            <p>{`${editing.name} (${editing.equipment_type})`}</p>
            <SelectField label="Status" value={editStatus} onChange={(e) => setEditStatus(e.target.value)} options={equipmentStatuses} />
            <SelectField
              label="Moved to department"
              value={editDepartment}
              onChange={(e) => setEditDepartment(e.target.value)}
              options={departmentOptions}
              error={editError || undefined}
            />
            <Button variant="primary" type="submit">Save changes</Button>
            <Button onClick={() => setEditing(null)}>Cancel</Button>
          </form>
        )}
        <DataTable
          caption="Equipment"
          rowHeader="name"
          rowKey={(e) => e.id}
          rows={equipment}
          emptyTitle="No equipment"
          columns={[
            { key: 'name', header: 'Name', render: (e) => e.name, sortValue: (e) => e.name },
            { key: 'type', header: 'Type', render: (e) => e.equipment_type, sortValue: (e) => e.equipment_type },
            { key: 'department', header: 'Department', render: (e) => departmentName(e.department_id), sortValue: (e) => departmentName(e.department_id) },
            { key: 'status', header: 'Status', render: (e) => <StatusLabel kind={equipmentKind[e.status] ?? 'attention'}>{equipmentWord(e.status)}</StatusLabel>, sortValue: (e) => e.status },
            ...(editable
              ? [{ key: 'action', header: 'Action', render: (e: Equipment) => <Button onClick={() => openEdit(e)}>{`Edit ${e.name}`}</Button> }]
              : []),
          ]}
        />
      </section>
    </div>
  );
}
