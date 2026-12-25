import React from 'react';
import { SampleDataNotice } from '../components/SampleDataNotice';
import { Doctor } from '../services/types';
import DoctorsSection from './DoctorsSection';

const doctors: Doctor[] = [
  {
    id: 'D001',
    name: 'Dr. Emily Rodriguez',
    specialty: 'Cardiology',
    experience: '15 years',
    email: 'emily.rodriguez@mediflow.com',
    phone: '(555) 100-2001',
    schedule: 'Mon-Fri, 8:00 AM - 5:00 PM',
    isActive: true,
  },
  {
    id: 'D002',
    name: 'Dr. David Kim',
    specialty: 'Internal Medicine',
    experience: '12 years',
    email: 'david.kim@mediflow.com',
    phone: '(555) 100-2002',
    schedule: 'Mon-Fri, 9:00 AM - 6:00 PM',
    isActive: true,
  },
];

export const SampleDoctors: React.FC = () => (
  <>
    <SampleDataNotice what="doctor profiles" />
    <DoctorsSection
      doctors={doctors}
      onAddDoctor={async () => ({ success: false, error: "Doctors can't be saved yet." })}
      onRefresh={() => {}}
    />
  </>
);
