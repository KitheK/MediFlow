import React from 'react';
import { SampleDataNotice } from '../components/SampleDataNotice';
import { Appointment } from '../services/types';
import AppointmentsSection from './AppointmentsSection';

const appointments: Appointment[] = [
  {
    id: 'A001',
    patientId: 'P001',
    patientName: 'John Smith',
    doctorId: 'D001',
    doctorName: 'Dr. Emily Rodriguez',
    department: 'Cardiology',
    date: '2024-01-16',
    time: '10:00 AM',
    status: 'scheduled',
    notes: 'Routine checkup',
  },
  {
    id: 'A002',
    patientId: 'P002',
    patientName: 'Sarah Johnson',
    doctorId: 'D002',
    doctorName: 'Dr. David Kim',
    department: 'Internal Medicine',
    date: '2024-01-15',
    time: '11:30 AM',
    status: 'completed',
    notes: 'Follow-up appointment',
  },
];

export const SampleAppointments: React.FC = () => (
  <>
    <SampleDataNotice what="appointments" />
    <AppointmentsSection
      appointments={appointments}
      onAddAppointment={async () => ({ success: false, error: "Appointments can't be saved yet." })}
      onRefresh={() => {}}
    />
  </>
);
