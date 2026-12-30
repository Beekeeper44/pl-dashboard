// api/_auth.js — accounts, sessions and the guard every other route calls.
// The leading underscore keeps Vercel from serving this file as a route.
//
// - No open sign-up and no default passwords. An admin adds a person, then
//   sends them a one-time link (7 days) where they choose their own password.
// - Passwords are stored as scrypt hashes; session and link tokens as SHA-256.
// - Everything fails closed: no database, no data.

import { neon } from '@neondatabase/serverless';
import { randomBytes, scrypt, createHash, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const DB_URL = process.env.DATABASE_URL || process.env.POSTGRES_URL;
export const sql = DB_URL ? neon(DB_URL) : null;

export const OWNER = 'alan@arenaclub.com';
const COOKIE = '__Host-pl_session';
const SESSION_DAYS = 30;

// Starting list, written once when the table is empty. After that the Users
// tab is the source of truth, so removing someone there is permanent.
const SEED = [
  ['Alan Bailey', OWNER, 'admin'],
  ['Kaity Paul', 'kaity.paul@arenaclub.com', 'member'],
  ['Austin Crawford', 'austin.crawford@arenaclub.com', 'member'],
  ['Jordan Hunt', 'jordan.hunt@arenaclub.com', 'member'],
  ['Mikayla Flood', 'mikayla.flood@arenaclub.com', 'member'],
  ['Abe Dato', 'abe@precisionlabeling.com', 'member'],
  ['Ramy De Jesus', 'ramy@precisionlabeling.com', 'member'],
  ['Ehm Crucillo', 'rosemarie@precisionlabeling.com', 'member'],
  ['Gino Policarpio', 'gino@precisionlabeling.com', 'member'],
  ['Jensen Manalastas', 'jensen@precisionlabeling.com', 'member'],
  ['Ma. Julaila Castillo', 'julailacastillo@precisionlabeling.com', 'member'],
  ['Paul Nico Andrade', 'nico@precisionlabeling.com', 'member'],
  ['Karl Calma', 'karl@precisionlabeling.com', 'member'],
  ['Peter Magat', 'peds@precisionlabeling.com', 'member'],
];

let ready = null;
export function ensureTables() {
  if (!sql) {
    const e = new Error('Sign-in needs the Neon database. Connect it in Vercel under Storage, then redeploy.');
    e.status = 503;
    return Promise.reject(e);
  }
  if (!ready) {
    ready = (async () => {
      await sql`create table if not exists pl_users (
        email text primary key, name text not null, role text not null default 'member',
        active boolean not null default true, pass text,
        invite_hash text, invite_exp timestamptz,
        last_login timestamptz, created_at timestamptz not null default now())`;
      await sql`create table if not exists pl_sessions (
        token_hash text primary key, email text not null, expires_at timestamptz not null)`;
      await sql`create table if not exists pl_login_fails (
        key text primary key, n int not null, until timestamptz not null)`;
      const [{ n }] = await sql`select count(*)::int as n from pl_users`;
      if (!n) {
        for (const [name, email, role] of SEED) {
          await sql`insert into pl_users (email, name, role) values (${email}, ${name}, ${role})
                    on conflict (email) do nothing`;
        }
      }
    })().catch((e) => { ready = null; throw e; });
  }
  return ready;
}

// ---- secrets ----
const scryptP = promisify(scrypt);
export const sha = (s) => createHash('sha256').update(String(s)).digest('hex');
export const newToken = () => randomBytes(32).toString('base64url');

export async function hashPassword(pw) {
  const salt = randomBytes(16);
  const key = await scryptP(pw, salt, 64);
  return `${salt.toString('hex')}:${key.toString('hex')}`;
}
const DUMMY = `${'0'.repeat(32)}:${'0'.repeat(128)}`;
// With no stored hash the work is still done, so timing doesn't reveal which
// emails have accounts.
export async function checkPassword(pw, stored) {
  const [salt, key] = (stored || DUMMY).split(':');
  const got = await scryptP(String(pw), Buffer.from(salt, 'hex'), 64);
  return timingSafeEqual(got, Buffer.from(key, 'hex')) && !!stored;
}
export function sameSecret(a, b) {
  return timingSafeEqual(Buffer.from(sha(a), 'hex'), Buffer.from(sha(b), 'hex'));
}

// ---- lockout: counts failures per key in a 15-minute window ----
export async function isLocked(limits) {
  for (const [key, max] of limits) {
    const [r] = await sql`select n from pl_login_fails where key = ${key} and until > now()`;
    if (r && r.n >= max) return true;
  }
  return false;
}
export async function addFail(limits) {
  for (const [key] of limits) {
    await sql`insert into pl_login_fails (key, n, until) values (${key}, 1, now() + interval '15 minutes')
      on conflict (key) do update set
        n = case when pl_login_fails.until > now() then pl_login_fails.n + 1 else 1 end,
        until = case when pl_login_fails.until > now() then pl_login_fails.until else now() + interval '15 minutes' end`;
  }
}
export const clearFail = (key) => sql`delete from pl_login_fails where key = ${key}`;

// ---- sessions ----
function readCookie(req) {
  for (const part of String(req.headers?.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === COOKIE) return part.slice(i + 1).trim();
  }
  return '';
}
const setCookie = (res, value, days) => res.setHeader('Set-Cookie',
  `${COOKIE}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${days * 86400}`);

export async function startSession(res, email) {
  const token = newToken();
  await sql`delete from pl_sessions where expires_at < now()`;
  await sql`insert into pl_sessions (token_hash, email, expires_at)
            values (${sha(token)}, ${email}, now() + make_interval(days => ${SESSION_DAYS}))`;
  await sql`update pl_users set last_login = now() where email = ${email}`;
  setCookie(res, token, SESSION_DAYS);
}
// Opening the page renews the 30 days, so a wall screen stays signed in.
export async function renewSession(req, res) {
  const token = readCookie(req);
  await sql`update pl_sessions set expires_at = now() + make_interval(days => ${SESSION_DAYS})
            where token_hash = ${sha(token)}`;
  setCookie(res, token, SESSION_DAYS);
}
export async function endSession(req, res) {
  const token = readCookie(req);
  if (token) await sql`delete from pl_sessions where token_hash = ${sha(token)}`;
  setCookie(res, '', 0);
}

export async function currentUser(req) {
  await ensureTables();
  const token = readCookie(req);
  if (!token) return null;
  const [u] = await sql`select u.email, u.name, u.role from pl_sessions s
    join pl_users u on u.email = s.email
    where s.token_hash = ${sha(token)} and s.expires_at > now() and u.active`;
  return u || null;
}

// Returns the user, or answers the request itself and returns null.
export async function requireUser(req, res, role) {
  res.setHeader('Cache-Control', 'private, no-store');
  try {
    const me = await currentUser(req);
    if (!me) { res.status(401).json({ error: 'Please sign in.' }); return null; }
    if (role === 'admin' && me.role !== 'admin') {
      res.status(403).json({ error: 'Admins only.' }); return null;
    }
    return me;
  } catch (e) {
    if (!e.status) console.error('auth', e);
    res.status(503).json({ error: e.status ? e.message : 'Sign-in is unavailable right now. Try again.' });
    return null;
  }
}
