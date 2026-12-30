import { getAccessToken } from '../../app/session';
import { forgetPass } from './store';

let started = false;

export function watchSignOut(every = 100) {
  if (started) return;
  started = true;
  let had = getAccessToken() !== null;
  if (!had) void forgetPass();
  const check = () => {
    const has = getAccessToken() !== null;
    if (!has && had) void forgetPass();
    had = has;
  };
  setInterval(check, every);
  window.addEventListener('pagehide', () => {
    if (getAccessToken() === null) void forgetPass();
  });
}
