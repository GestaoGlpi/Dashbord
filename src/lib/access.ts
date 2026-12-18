import {
  adminResetLinkFn,
  adminVerifyEmailFn,
  completePasswordResetFn,
  deleteUserFn,
  getAuthConfig,
  getMe,
  listUsersFn,
  manageAccessFn,
  requestPasswordResetFn,
  resendVerificationFn,
  signInFn,
  signOutFn,
  signUpFn,
  updateDisplayNameFn,
  verifyEmailFn,
} from "./auth.functions";

export * from "./auth-schema";

/**
 * Contas e sessão. A autenticação acontece no servidor (cookie HttpOnly);
 * este módulo é a fachada usada pelas telas.
 */

export type Role = "admin" | "viewer";

export interface CurrentUser {
  id: string;
  name: string;
  email: string;
  role: Role | null;
  label: string;
}

export type UserSummary = Awaited<ReturnType<typeof listUsersFn>>[number];

const listeners = new Set<() => void>();
export function onAuthChange(fn: () => void) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

let cache: { at: number; user: CurrentUser | null } | null = null;
const emit = () => {
  cache = null;
  listeners.forEach((l) => l());
};

/** Usuário da sessão (memorizado por alguns segundos para evitar chamadas repetidas). */
export async function getCurrentUser(force = false): Promise<CurrentUser | null> {
  if (!force && cache && Date.now() - cache.at < 5_000) return cache.user;
  const user = await getMe();
  cache = { at: Date.now(), user };
  return user;
}

export const fetchAuthConfig = () => getAuthConfig();

export async function signUp(input: { name: string; email: string; password: string }) {
  const r = await signUpFn({ data: input });
  emit();
  return r;
}

export async function signIn(input: { email: string; password: string }) {
  const r = await signInFn({ data: input });
  emit();
  return r;
}

export async function signOut() {
  await signOutFn();
  emit();
}

export const resendVerification = (email: string) => resendVerificationFn({ data: { email } });

export async function verifyEmail(token: string) {
  const r = await verifyEmailFn({ data: { token } });
  emit();
  return r;
}

export const requestPasswordRecovery = (email: string) =>
  requestPasswordResetFn({ data: { email } });

export const completePasswordReset = (token: string, password: string, confirm: string) =>
  completePasswordResetFn({ data: { token, password, confirm } });

// ---------------------------------------------------------------------------
// Gestão de usuários (administrador)
// ---------------------------------------------------------------------------

export const listUsers = () => listUsersFn();

export async function updateDisplayName(userId: string, name: string) {
  await updateDisplayNameFn({ data: { userId, name } });
  emit();
}

export async function manageAccess(userId: string, role: Role | "none") {
  await manageAccessFn({ data: { userId, role } });
  emit();
}

export const deleteUser = (userId: string) => deleteUserFn({ data: { userId } });

export const createResetLink = (userId: string) => adminResetLinkFn({ data: { userId } });

export const verifyUserEmail = (userId: string) => adminVerifyEmailFn({ data: { userId } });
