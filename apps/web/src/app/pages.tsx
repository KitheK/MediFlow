import type { ComponentType, ReactElement } from 'react';
import { Route } from 'react-router-dom';
import PatientAppointments from '../patient/appointments';
import PatientCheckIn from '../patient/checkin';
import PatientDecisions from '../patient/decisions';
import PatientDetails from '../patient/details';
import PatientHome from '../patient/home';
import PatientJoin from '../patient/join';
import PatientPass from '../patient/pass';
import PatientRecord from '../patient/record';
import StaffAdmissions from '../staff/admissions';
import StaffAnalytics from '../staff/analytics';
import StaffAppointments from '../staff/appointments';
import StaffBeds from '../staff/beds';
import StaffClinicCode from '../staff/clinic-code';
import StaffDashboard from '../staff/dashboard';
import StaffDecisions from '../staff/decisions';
import StaffInvite from '../staff/invite';
import StaffMatches from '../staff/matches';
import StaffPatients from '../staff/patients';
import StaffPeople from '../staff/people';
import StaffScan from '../staff/scan';
import StaffSettings from '../staff/settings';
import { canOpenPatients } from './permissions';
import { RoleOnly } from './RoleOnly';

interface Page {
  folder: string;
  Content: ComponentType;
  allowed?: (role: string) => boolean;
}

export const staffPages: Page[] = [
  { folder: 'staff/dashboard', Content: StaffDashboard },
  { folder: 'staff/analytics', Content: StaffAnalytics },
  { folder: 'staff/people', Content: StaffPeople },
  { folder: 'staff/beds', Content: StaffBeds },
  { folder: 'staff/settings', Content: StaffSettings },
  { folder: 'staff/patients', Content: StaffPatients, allowed: canOpenPatients },
  { folder: 'staff/admissions', Content: StaffAdmissions, allowed: canOpenPatients },
  { folder: 'staff/appointments', Content: StaffAppointments, allowed: canOpenPatients },
  { folder: 'staff/decisions', Content: StaffDecisions, allowed: canOpenPatients },
  { folder: 'staff/scan', Content: StaffScan, allowed: canOpenPatients },
  { folder: 'staff/invite', Content: StaffInvite, allowed: canOpenPatients },
  { folder: 'staff/matches', Content: StaffMatches, allowed: canOpenPatients },
];

export const fullScreenPages: Page[] = [{ folder: 'staff/clinic-code', Content: StaffClinicCode }];

export const patientPages: Page[] = [
  { folder: 'patient/home', Content: PatientHome },
  { folder: 'patient/record', Content: PatientRecord },
  { folder: 'patient/details', Content: PatientDetails },
  { folder: 'patient/appointments', Content: PatientAppointments },
  { folder: 'patient/decisions', Content: PatientDecisions },
  { folder: 'patient/pass', Content: PatientPass },
  { folder: 'patient/checkin', Content: PatientCheckIn },
];

export const signedOutPages: Page[] = [{ folder: 'patient/join', Content: PatientJoin }];

export const routesFor = (pages: Page[]): ReactElement[] =>
  pages.map(({ folder, Content, allowed = () => true }) => (
    <Route
      key={folder}
      path={`/${folder}/*`}
      element={
        <RoleOnly allowed={allowed}>
          <div data-testid="page" data-folder={folder}>
            <Content />
          </div>
        </RoleOnly>
      }
    />
  ));
