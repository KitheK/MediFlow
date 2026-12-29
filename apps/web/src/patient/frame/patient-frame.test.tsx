import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import PatientFrame from './PatientFrame';
import { patientMenu } from './menu';

vi.mock('../../app/AuthContext', () => ({ useAuth: () => ({ user: { role: 'patient' }, logout: vi.fn() }) }));

const open = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route element={<PatientFrame />}>
          <Route path="/patient/*" element={<p>content</p>} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );

test('the menu has five places and the current one is marked', () => {
  open('/patient/record');
  const menu = screen.getByRole('navigation', { name: 'Main menu' });
  expect(patientMenu.map((item) => item.name)).toEqual(['Home', 'Visits', 'Decisions', 'Record', 'Details']);
  expect(menu.querySelectorAll('a')).toHaveLength(5);
  expect(screen.getByRole('link', { name: 'Record' })).toHaveAttribute('aria-current', 'page');
  expect(screen.getByRole('link', { name: 'Home' })).not.toHaveAttribute('aria-current');
  expect(screen.getByText('content')).toBeInTheDocument();
});

test('the menu comes after the page in the document and there is a sign out button', () => {
  open('/patient/home');
  const main = screen.getByRole('main');
  const menu = screen.getByRole('navigation', { name: 'Main menu' });
  expect(main.compareDocumentPosition(menu) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Sign out' })).toBeInTheDocument();
});
