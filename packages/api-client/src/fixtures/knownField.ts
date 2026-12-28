import type { paths } from '../generated/paths'

type Patient = paths['/patients']['post']['responses']['201']['content']['application/json']

export const identifier = (patient: Patient) => patient.id
