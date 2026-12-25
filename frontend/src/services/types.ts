export interface Doctor {
    id: string;
    name: string;
    specialty: string;
    experience: string;
    email: string;
    phone: string;
    schedule: string;
    isActive: boolean;
}

export interface DepartmentPerformance {
  department_name: string;
  occupancy_rate: number;
  patient_satisfaction: number;
  // Add other fields you expect from the API
}

export interface DepartmentData {
  name: string;
  occupancy: number;
  satisfaction: number;
}
export interface Appointment {
    id: string;
    patientId: string;
    patientName: string;
    doctorId: string;
    doctorName: string;
    department: string;
    date: string;
    time: string;
    status: 'scheduled' | 'completed' | 'cancelled';
    notes?: string;
}
