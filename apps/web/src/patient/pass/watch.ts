import { getAccessToken } from '../../app/session';
import { forgetPass } from './store';

let started = false;

export function watchSignOut(every = 500) {
  if (started) return;
  started = true;
  let had = getAccessToken() !== null;
  setInterval(() => {
    const has = getAccessToken() !== null;
    if (had && !has) void forgetPass();
    had = has;
  }, every);
}
