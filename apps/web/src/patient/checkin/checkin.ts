export interface CheckIn {
  appointment_id: string;
  hospital_id: string;
  starts_at: string;
  preparation: string[];
}

export const NOT_ACCEPTED =
  "That code didn't work. Scan the code on the clinic screen again, because it changes every 30 seconds. Check too that you have an appointment at this clinic today.";
export const TOO_MANY = 'Too many tries. Wait a few minutes, then try again.';
export const OFFLINE = "We couldn't reach MediFlow. Check your connection, then try again.";

export const cleanCode = (text: string) => decodeURIComponent(text).replace(/^#?(code=)?/, '').trim();

export const refusalFor = (status: number | undefined) => {
  if (status === 429) return TOO_MANY;
  if (status === undefined) return OFFLINE;
  return NOT_ACCEPTED;
};

export const startsAtText = (iso: string) =>
  `${new Date(iso).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}, ${new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`;
