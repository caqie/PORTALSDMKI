import { Pegawai, PPPKUserAccount, PPPKUserRoleOverride, PPPKUserStatus } from '../types';

// Keep server-signed Bearer token strictly in JS memory (never in localStorage/sessionStorage)
let inMemoryPppkToken: string | null = null;

export const getPppkSessionToken = (): string | null => inMemoryPppkToken;

export const setPppkSessionToken = (token: string | null): void => {
  inMemoryPppkToken = token;
};

export const clearPppkSessionToken = (): void => {
  inMemoryPppkToken = null;
};

const authHeaders = (extra?: Record<string, string>): Record<string, string> => {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(extra || {})
  };
  if (inMemoryPppkToken) {
    headers['Authorization'] = `Bearer ${inMemoryPppkToken}`;
  }
  return headers;
};

export interface PppkLoginResponse {
  success: boolean;
  token?: string;
  authSource?: 'PPPK_DIRECTORY' | 'PORTAL_SDM';
  mustChangePassword?: boolean;
  user?: PPPKUserAccount;
  portalUser?: {
    id: string;
    nip: string;
    name: string;
    role: string;
    roles: string[];
    foto?: string;
    status?: string;
  };
  portalAdminRole?: string;
  portalAdminRoles?: string[];
  error?: string;
}

export async function loginEvaluasiPppk(identifier: string, password: string): Promise<PppkLoginResponse> {
  const res = await fetch('/api/pppk/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier, password })
  });
  const data = (await res.json().catch(() => ({}))) as PppkLoginResponse;
  if (!res.ok || !data.success) {
    throw new Error(data?.error || 'Gagal memproses login Evaluasi PPPK.');
  }
  if (data.token) {
    setPppkSessionToken(data.token);
  }
  return data;
}

export async function fetchPppkSessionMe(): Promise<{
  success: boolean;
  authSource: 'PPPK_DIRECTORY' | 'PORTAL_SDM';
  isAdmin: boolean;
  mustChangePassword: boolean;
  user: PPPKUserAccount | null;
}> {
  const res = await fetch('/api/pppk/auth/me', {
    headers: authHeaders()
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.success) {
    const err = new Error(data?.error || 'Sesi autentikasi berakhir.');
    (err as any).status = res.status;
    throw err;
  }
  return data;
}

export async function changePppkPassword(params: {
  currentPassword?: string;
  newPassword: string;
  confirmPassword: string;
}): Promise<{
  success: boolean;
  token: string;
  mustChangePassword: boolean;
  user: PPPKUserAccount;
}> {
  const res = await fetch('/api/pppk/auth/change-password', {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify(params)
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.success) {
    throw new Error(data?.error || 'Gagal menyimpan kata sandi baru.');
  }
  if (data.token) {
    setPppkSessionToken(data.token);
  }
  return data;
}

export async function fetchPppkUsers(): Promise<PPPKUserAccount[]> {
  const res = await fetch('/api/pppk/users', {
    headers: authHeaders()
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.success) {
    const err = new Error(data?.error || 'Gagal memuat daftar user Evaluasi PPPK.');
    (err as any).status = res.status;
    throw err;
  }
  return Array.isArray(data.users) ? data.users : [];
}

export async function syncPppkUsersFromPegawai(employees: Pegawai[]): Promise<{
  addedCount: number;
  updatedCount: number;
  skippedDeletedCount: number;
  users: PPPKUserAccount[];
}> {
  const compactEmployees = (employees || []).map((e) => ({
    nip: e.nip,
    nama: e.nama,
    jabatan: e.jabatan,
    unitKerja: e.unitKerja,
    jenisPegawai: e.jenisPegawai,
    pangkat: e.pangkat,
    golRuang: e.golRuang,
    foto: e.foto && !e.foto.startsWith('data:') ? e.foto : ''
  }));
  const res = await fetch('/api/pppk/users/sync-from-pegawai', {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify({ employees: compactEmployees })
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.success) {
    const err = new Error(data?.error || 'Gagal menyinkronkan data pegawai.');
    (err as any).status = res.status;
    throw err;
  }
  return {
    addedCount: data.addedCount || 0,
    updatedCount: data.updatedCount || 0,
    skippedDeletedCount: data.skippedDeletedCount || 0,
    users: Array.isArray(data.users) ? data.users : []
  };
}

export async function createPppkUser(payload: {
  nip: string;
  nama: string;
  jabatan?: string;
  unitKerja?: string;
  jenisPegawai?: string;
  pangkat?: string;
  golRuang?: string;
  roleOverride?: PPPKUserRoleOverride;
  status?: PPPKUserStatus;
  password?: string;
  mustChangePassword?: boolean;
  source?: 'PEGAWAI_SYNC' | 'MANUAL';
}): Promise<PPPKUserAccount> {
  const res = await fetch('/api/pppk/users', {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify(payload)
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.success) {
    const err = new Error(data?.error || 'Gagal menambahkan user baru.');
    (err as any).status = res.status;
    throw err;
  }
  return data.user;
}

export async function updatePppkUser(
  nip: string,
  payload: {
    nama?: string;
    jabatan?: string;
    unitKerja?: string;
    jenisPegawai?: string;
    pangkat?: string;
    golRuang?: string;
    roleOverride?: PPPKUserRoleOverride;
    status?: PPPKUserStatus;
    password?: string;
    mustChangePassword?: boolean;
  }
): Promise<PPPKUserAccount> {
  const res = await fetch(`/api/pppk/users/${encodeURIComponent(nip)}`, {
    method: 'PUT',
    headers: authHeaders(),
    body: JSON.stringify(payload)
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.success) {
    const err = new Error(data?.error || 'Gagal memperbarui data user.');
    (err as any).status = res.status;
    throw err;
  }
  return data.user;
}

export async function resetPppkUserPassword(nip: string): Promise<PPPKUserAccount> {
  const res = await fetch(`/api/pppk/users/${encodeURIComponent(nip)}/reset-password`, {
    method: 'POST',
    headers: authHeaders()
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.success) {
    const err = new Error(data?.error || 'Gagal mereset kata sandi ke default.');
    (err as any).status = res.status;
    throw err;
  }
  return data.user;
}

export async function togglePppkUserStatus(nip: string, status: PPPKUserStatus): Promise<PPPKUserAccount> {
  const res = await fetch(`/api/pppk/users/${encodeURIComponent(nip)}/status`, {
    method: 'PATCH',
    headers: authHeaders(),
    body: JSON.stringify({ status })
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.success) {
    const err = new Error(data?.error || 'Gagal mengubah status user.');
    (err as any).status = res.status;
    throw err;
  }
  return data.user;
}

export async function deletePppkUser(nip: string): Promise<void> {
  const res = await fetch(`/api/pppk/users/${encodeURIComponent(nip)}`, {
    method: 'DELETE',
    headers: authHeaders()
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.success) {
    const err = new Error(data?.error || 'Gagal menghapus user.');
    (err as any).status = res.status;
    throw err;
  }
}
