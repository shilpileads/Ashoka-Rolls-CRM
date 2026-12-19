"use server";
import { redirect } from "next/navigation";
import { one, run } from "./db";
import { actingUser } from "./session";
import { goodPassword, hashPassword, setupKey } from "./auth";

async function admin() {
  const { me } = await actingUser();
  if (me?.role !== "admin") redirect("/desk");
  return me;
}
const text = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const done = (m: string) => redirect(`/desk/people?${m}`);
const ROLES = ["entry", "sales", "md", "admin"];

/** Gives a login to a new person (or to someone already listed). The password is the temporary one: they are asked to choose their own at first sign-in. */
export async function addPerson(f: FormData) {
  await admin();
  const id = parseInt(text(f, "id"), 10);
  const username = text(f, "username").toLowerCase(), password = text(f, "password"), role = text(f, "role");
  if (!/^[a-z0-9._-]{3,30}$/.test(username)) done("err=" + encodeURIComponent("Username: 3 to 30 letters, numbers, dots or dashes, no spaces."));
  if (!goodPassword(password)) done("err=" + encodeURIComponent("The temporary password must be at least 8 characters."));
  if (await one("SELECT 1 FROM app_users WHERE lower(username)=$1 AND id IS DISTINCT FROM $2", [username, Number.isInteger(id) ? id : null])) done("err=" + encodeURIComponent("That username is already taken."));
  if (Number.isInteger(id)) {
    await run("UPDATE app_users SET username=$2, password_hash=$3, must_change=true, active=true WHERE id=$1", [id, username, hashPassword(password)]);
  } else {
    const name = text(f, "name");
    if (name.length < 2) done("err=" + encodeURIComponent("Type the person's name."));
    if (!ROLES.includes(role)) done("err=" + encodeURIComponent("Choose what this person does."));
    await run("INSERT INTO app_users (name, role, active, username, password_hash, must_change) VALUES ($1,$2,true,$3,$4,true)", [name, role, username, hashPassword(password)]);
  }
  done("ok=" + encodeURIComponent(`Login made for ${username}. Give them the temporary password; they choose their own when they first sign in.`));
}

/** First time only: nobody has a login yet, so the admin makes hers with the one-time key from data/setup.key. */
export async function firstLogin(f: FormData) {
  if (text(f, "key") !== setupKey()) redirect("/login");
  if (await one("SELECT 1 FROM app_users WHERE username IS NOT NULL LIMIT 1")) redirect("/login");
  const id = parseInt(text(f, "id"), 10), username = text(f, "username").toLowerCase(), password = text(f, "password");
  const back = (m: string) => redirect(`/setup?key=${encodeURIComponent(text(f, "key"))}&err=${encodeURIComponent(m)}`);
  if (!/^[a-z0-9._-]{3,30}$/.test(username)) back("Username: 3 to 30 letters, numbers, dots or dashes, no spaces.");
  if (!goodPassword(password)) back("The password must be at least 8 characters.");
  if (password !== text(f, "again")) back("The two passwords are not the same.");
  if (!(await one("SELECT 1 FROM app_users WHERE id=$1 AND role='admin' AND active", [id]))) back("Choose the admin.");
  await run("UPDATE app_users SET username=$2, password_hash=$3, must_change=false WHERE id=$1", [id, username, hashPassword(password)]);
  redirect("/login");
}

export async function resetPassword(f: FormData) {
  await admin();
  const id = parseInt(text(f, "id"), 10), password = text(f, "password");
  if (!Number.isInteger(id)) done("err=Not found");
  if (!goodPassword(password)) done("err=" + encodeURIComponent("The temporary password must be at least 8 characters."));
  await run("UPDATE app_users SET password_hash=$2, must_change=true WHERE id=$1 AND username IS NOT NULL", [id, hashPassword(password)]);
  done("ok=" + encodeURIComponent("New temporary password set. They choose their own at the next sign-in."));
}

export async function setActive(f: FormData) {
  const me = await admin();
  const id = parseInt(text(f, "id"), 10), on = text(f, "on") === "1";
  if (!Number.isInteger(id)) done("err=Not found");
  if (!on && id === me.id) done("err=" + encodeURIComponent("You cannot switch yourself off."));
  await run("UPDATE app_users SET active=$2 WHERE id=$1", [id, on]);
  done("ok=" + encodeURIComponent(on ? "Switched on." : "Switched off: they can no longer sign in."));
}

export async function setRole(f: FormData) {
  const me = await admin();
  const id = parseInt(text(f, "id"), 10), role = text(f, "role");
  if (!Number.isInteger(id) || !ROLES.includes(role)) done("err=Not found");
  if (id === me.id && role !== "admin") done("err=" + encodeURIComponent("You cannot take admin away from yourself."));
  await run("UPDATE app_users SET role=$2 WHERE id=$1", [id, role]);
  done("ok=" + encodeURIComponent("Role changed. It applies the next time they sign in."));
}
