// api/auth.js — sign in, set a password, and manage users.
//   GET                          -> { me, setup }
//   POST { action, ... }         -> see ACTIONS

import {
  sql, OWNER, ensureTables, sha, newToken, hashPassword, checkPassword, sameSecret,
  isLocked, addFail, clearFail, startSession, renewSession, endSession, currentUser,
} from './_auth.js';

const SETUP_CODE = String(process.env.SETUP_CODE || '');
const setupOn = SETUP_CODE.length >= 16;

const fail = (status, message) => Object.assign(new Error(message), { status });
const cleanEmail = (v) => String(v || '').trim().toLowerCase();
const ipOf = (req) => String(req.headers['x-real-ip'] || req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'unknown';

function goodPassword(pw) {
  if (typeof pw !== 'string' || pw.length < 10) throw fail(400, 'Use at least 10 characters.');
  if (pw.length > 200) throw fail(400, 'That password is too long.');
  return pw;
}
async function guarded(limits, check) {
  if (await isLocked(limits)) throw fail(429, 'Too many tries. Wait 15 minutes, then try again.');
  const ok = await check();
  if (!ok) await addFail(limits);
  return ok;
}
async function target(body) {
  const [u] = await sql`select email, name, role, active from pl_users where email = ${cleanEmail(body.email)}`;
  if (!u) throw fail(404, 'That user is no longer on the list.');
  return u;
}

const OPEN = {
  async login(body, req, res) {
    const email = cleanEmail(body.email), ip = ipOf(req);
    const mine = `login:${email}|${ip}`;
    const [u] = await sql`select email, name, role, pass, active from pl_users where email = ${email}`;
    const ok = await guarded([[mine, 8], [`ip:${ip}`, 60], [`email:${email}`, 100]],
      async () => (await checkPassword(body.password || '', u?.pass)) && u.active);
    if (!ok) throw fail(401, 'Email or password is wrong.');
    await clearFail(mine);
    await startSession(res, email);
    return { me: { email, name: u.name, role: u.role } };
  },
  // First sign-in for the owner, and the way back in if he forgets his
  // password. Only works while SETUP_CODE is set on the deployment.
  async setup(body, req, res) {
    if (!setupOn) throw fail(403, 'Setup is off. Add SETUP_CODE (16+ characters) in Vercel, then redeploy.');
    const ok = await guarded([['setup:' + ipOf(req), 8], ['setup', 100]],
      async () => sameSecret(body.code || '', SETUP_CODE));
    if (!ok) throw fail(401, 'That setup code is wrong.');
    const pass = await hashPassword(goodPassword(body.password));
    await sql`insert into pl_users (email, name, role, pass) values (${OWNER}, 'Alan Bailey', 'admin', ${pass})
      on conflict (email) do update set pass = excluded.pass, role = 'admin', active = true`;
    await sql`delete from pl_sessions where email = ${OWNER}`;
    await startSession(res, OWNER);
    return { me: { email: OWNER, name: 'Alan Bailey', role: 'admin' } };
  },
  async invite_info(body) {
    const [u] = await sql`select name, email from pl_users
      where invite_hash = ${sha(body.token || '')} and invite_exp > now() and active`;
    if (!u) throw fail(410, 'This link has expired or was already used. Ask Alan for a new one.');
    return u;
  },
  async invite_accept(body, req, res) {
    const pass = await hashPassword(goodPassword(body.password));
    const [u] = await sql`update pl_users set pass = ${pass}, invite_hash = null, invite_exp = null
      where invite_hash = ${sha(body.token || '')} and invite_exp > now() and active
      returning email, name, role`;
    if (!u) throw fail(410, 'This link has expired or was already used. Ask Alan for a new one.');
    await sql`delete from pl_sessions where email = ${u.email}`;
    await startSession(res, u.email);
    return { me: u };
  },
  async logout(body, req, res) { await endSession(req, res); return { ok: true }; },
};

const SIGNED_IN = {
  async password(body, req, res, me) {
    const [u] = await sql`select pass from pl_users where email = ${me.email}`;
    const ok = await guarded([[`pw:${me.email}`, 8]], () => checkPassword(body.current || '', u?.pass));
    if (!ok) throw fail(400, 'Your current password is wrong.');
    const pass = await hashPassword(goodPassword(body.password));
    await sql`update pl_users set pass = ${pass} where email = ${me.email}`;
    await sql`delete from pl_sessions where email = ${me.email}`;
    await startSession(res, me.email);
    return { ok: true };
  },
};

const ADMIN = {
  async users() {
    return { owner: OWNER, users: await sql`select email, name, role, active, last_login,
      pass is not null as has_password,
      (invite_hash is not null and invite_exp > now()) as link_open
      from pl_users order by (role = 'admin') desc, name` };
  },
  async add(body) {
    const email = cleanEmail(body.email), name = String(body.name || '').trim().slice(0, 80);
    if (!name) throw fail(400, 'Enter a name.');
    if (!/^[^\s@<>"']+@[^\s@<>"']+\.[a-z]{2,}$/.test(email)) throw fail(400, 'Enter a valid email.');
    const role = body.role === 'admin' ? 'admin' : 'member';
    const [u] = await sql`insert into pl_users (email, name, role) values (${email}, ${name}, ${role})
      on conflict (email) do nothing returning email`;
    if (!u) throw fail(409, 'That email is already on the list.');
    return { ok: true };
  },
  // One-time link: first password for a new user, or a reset for anyone else.
  async invite(body, req, res, me) {
    const u = await target(body);
    if (u.email === OWNER && me.email !== OWNER) throw fail(403, 'Only Alan can reset his own password.');
    if (!u.active) throw fail(400, 'Turn this user on first.');
    const token = newToken();
    await sql`update pl_users set invite_hash = ${sha(token)}, invite_exp = now() + interval '7 days'
              where email = ${u.email}`;
    return { token, name: u.name, email: u.email };
  },
  async update(body) {
    const u = await target(body);
    if (u.email === OWNER) throw fail(400, 'Alan always stays an active admin.');
    const role = body.role === undefined ? u.role : body.role === 'admin' ? 'admin' : 'member';
    const active = body.active === undefined ? u.active : body.active === true;
    await sql`update pl_users set role = ${role}, active = ${active} where email = ${u.email}`;
    if (!active) {
      await sql`delete from pl_sessions where email = ${u.email}`;
      await sql`update pl_users set invite_hash = null, invite_exp = null where email = ${u.email}`;
    }
    return { ok: true };
  },
  async remove(body) {
    const u = await target(body);
    if (u.email === OWNER) throw fail(400, 'Alan always stays an active admin.');
    await sql`delete from pl_sessions where email = ${u.email}`;
    await sql`delete from pl_users where email = ${u.email}`;
    return { ok: true };
  },
};

const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'private, no-store');
  try {
    await ensureTables();
    if (req.method === 'GET') {
      const me = await currentUser(req);
      if (me) await renewSession(req, res);
      return res.status(200).json({ me, setup: setupOn });
    }
    if (req.method !== 'POST') throw fail(405, 'Method not allowed.');
    if (!/^application\/json/i.test(req.headers['content-type'] || '')) throw fail(415, 'Send JSON.');
    const origin = req.headers.origin;
    if (origin && new URL(origin).host !== req.headers.host) throw fail(403, 'Wrong site.');
    const body = (typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body) || {};
    const action = String(body.action || '');

    if (has(OPEN, action)) return res.status(200).json(await OPEN[action](body, req, res));
    const me = await currentUser(req);
    if (!me) throw fail(401, 'Please sign in.');
    if (has(SIGNED_IN, action)) return res.status(200).json(await SIGNED_IN[action](body, req, res, me));
    if (!has(ADMIN, action)) throw fail(400, 'Unknown action.');
    if (me.role !== 'admin') throw fail(403, 'Admins only.');
    return res.status(200).json(await ADMIN[action](body, req, res, me));
  } catch (e) {
    if (!e.status) console.error('auth', e);
    return res.status(e.status || 500).json({ error: e.status ? e.message : 'Something went wrong. Try again.' });
  }
}
