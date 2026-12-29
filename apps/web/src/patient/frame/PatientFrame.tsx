import { Link, Outlet, useLocation } from 'react-router-dom';
import { Icon } from 'ui/icons';
import { useAuth } from '../../app/AuthContext';
import { patientMenu } from './menu';
import './frame.css';

const isCurrent = (pathname: string, href: string) => pathname === href || pathname.startsWith(`${href}/`);

export default function PatientFrame() {
  const { logout } = useAuth();
  const { pathname } = useLocation();
  return (
    <div className="mf-pframe">
      <header className="mf-pframe-bar">
        <span className="mf-pframe-brand">MediFlow</span>
        <button type="button" className="mf-pframe-signout" aria-label="Sign out" onClick={() => void logout()}>
          <Icon name="signOut" size={22} />
        </button>
      </header>
      <main className="mf-pframe-page">
        <Outlet />
      </main>
      <nav aria-label="Main menu" className="mf-pframe-menu">
        {patientMenu.map((item) => (
          <Link key={item.href} to={item.href} aria-current={isCurrent(pathname, item.href) ? 'page' : undefined}>
            <Icon name={item.icon} size={24} />
            <span>{item.name}</span>
          </Link>
        ))}
      </nav>
    </div>
  );
}
