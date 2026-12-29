export interface HistoryItem {
  id: string;
  at: string;
  action: string;
  part: string;
  fields: string[];
}

const partNames: Record<string, string> = {
  patients: 'your details',
  contacts: 'your contacts',
  allergies: 'your allergies',
  medicines: 'your medicines',
  conditions: 'your conditions',
  tests: 'your test results',
};

const fieldNames: Record<string, string> = {
  first_name: 'first name',
  last_name: 'last name',
  birth_date: 'date of birth',
  sex: 'sex',
  phone: 'phone',
  email: 'email',
  address: 'address',
  insurance_provider: 'insurance provider',
  insurance_number: 'insurance number',
  name: 'name',
  relationship: 'relationship',
  emergency: 'emergency contact',
};

const verbs: Record<string, string> = {
  viewed: 'Someone looked at',
  created: 'Something was added to',
  changed: 'A change was made to',
  archived: 'Your record was archived',
  refused: 'Someone was refused access to',
};

export const partName = (part: string) => partNames[part] ?? 'your record';

export const fieldName = (field: string) => fieldNames[field] ?? 'a detail';

export const describeEntry = ({ action, part, fields }: HistoryItem) => {
  const verb = verbs[action] ?? 'Something happened to';
  if (action === 'archived') return verb;
  const named = fields.length > 0 ? ` (${fields.map(fieldName).join(', ')})` : '';
  return `${verb} ${partName(part)}${named}`;
};

export const whenOf = (iso: string) =>
  new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
