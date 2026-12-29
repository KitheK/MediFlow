import { useEffect, useState, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Icon } from 'ui/icons';
import { useAuth } from './AuthContext';
import { menuFor, settingsItem, type MenuItem } from './menu';
import './frame.css';

const isCurrent = (pathname: string, href: string) => pathname === href || pathname.startsWith(`${href}/`);

function MenuLink({ item, pathname, onPick }: { item: MenuItem; pathname: string; onPick: () => void }) {
  return (
    <Link to={item.href} className="mf-link" onClick={onPick} aria-current={isCurrent(pathname, item.href) ? 'page' : undefined}>
      <Icon name={item.icon} />
      {item.name}
    </Link>
  );
}

export function StaffFrame({ children }: { children: ReactNode }) {
  const { user, logout } = useAuth();
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);
  const groups = menuFor(user?.role ?? '');

  useEffect(() => setOpen(false), [pathname]);

  useEffect(() => {
    if (!open) return undefined;
    const close = (event: KeyboardEvent) => event.key === 'Escape' && setOpen(false);
    document.addEventListener('keydown', close);
    return () => document.removeEventListener('keydown', close);
  }, [open]);

  return (
    <div className="mf-frame">
      <div className="mf-bar">
        <button
          type="button"
          className="mf-icon-button"
          aria-label="Menu"
          aria-expanded={open}
          aria-controls="main-menu"
          onClick={() => setOpen(!open)}
        >
          <Icon name={open ? 'decline' : 'open'} />
        </button>
        <span className="mf-brand">MediFlow</span>
      </div>
      <nav id="main-menu" aria-label="Main menu" className="mf-menu" data-open={open}>
        <div className="mf-brand">MediFlow</div>
        {groups.map((group) => (
          <div key={group.name}>
            <div className="mf-menu-heading">{group.name}</div>
            <ul>
              {group.items.map((item) => (
                <li key={item.href}>
                  <MenuLink item={item} pathname={pathname} onPick={() => setOpen(false)} />
                </li>
              ))}
            </ul>
          </div>
        ))}
        <div className="mf-account">
          <div className="mf-account-name">
            <div>{[user?.first_name, user?.last_name].filter(Boolean).join(' ')}</div>
            <div className="mf-account-role">{user?.role}</div>
          </div>
          <Link to={settingsItem.href} className="mf-icon-button" aria-label={settingsItem.name}
            aria-current={isCurrent(pathname, settingsItem.href) ? 'page' : undefined}>
            <Icon name={settingsItem.icon} />
          </Link>
          <button type="button" className="mf-icon-button" aria-label="Sign out" onClick={() => void logout()}>
            <Icon name="signOut" />
          </button>
        </div>
      </nav>
      <main className="mf-page">{children}</main>
    </div>
  );
}
