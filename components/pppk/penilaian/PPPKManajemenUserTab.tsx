import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Pegawai,
  PPPKUserAccount,
  PPPKUserRoleOverride,
  PPPKUserStatus
} from '../../../types';
import { SimRole } from './RoleAndPeriodSelectorBar';
import { fetchPegawaiFromSheets } from '../../../spreadsheetService';
import {
  getPppkSessionToken,
  loginEvaluasiPppk,
  fetchPppkUsers,
  syncPppkUsersFromPegawai,
  createPppkUser,
  updatePppkUser,
  resetPppkUserPassword,
  togglePppkUserStatus,
  deletePppkUser
} from '../../../services/pppkUserService';

interface PPPKManajemenUserTabProps {
  activeRole: SimRole;
  activePegawai: Pegawai | null;
  allEmployees: Pegawai[];
  currentUserNip?: string;
  showToast?: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

const ITEMS_PER_PAGE = 25;

const ROLE_OVERRIDE_OPTIONS: { value: PPPKUserRoleOverride; label: string; helper: string }[] = [
  {
    value: 'AUTO',
    label: 'Otomatis (Sesuai Pegawai & Penugasan)',
    helper: 'PPPK menjadi PPPK yang Dinilai, PNS menjadi calon Pejabat Penilai / Rekan 360°'
  },
  {
    value: 'ADMIN',
    label: 'Admin Evaluasi PPPK',
    helper: 'Memiliki akses penuh Administrator di modul Evaluasi PPPK termasuk Manajemen User'
  },
  {
    value: 'PEJABAT_PENILAI',
    label: 'Pejabat Penilai',
    helper: 'Menetapkan tim 360° dan melakukan penilaian kinerja bawahan PPPK'
  },
  {
    value: 'PPPK_DINILAI',
    label: 'PPPK yang Dinilai',
    helper: 'Subjek evaluasi kinerja yang mengusulkan pejabat penilai dan mengunggah SKP'
  }
];

const getRoleOverrideLabel = (role: PPPKUserRoleOverride): string => {
  switch (role) {
    case 'ADMIN':
      return 'Admin Evaluasi';
    case 'PEJABAT_PENILAI':
      return 'Pejabat Penilai';
    case 'PPPK_DINILAI':
      return 'PPPK Dinilai';
    case 'AUTO':
    default:
      return 'Otomatis';
  }
};

export const PPPKManajemenUserTab: React.FC<PPPKManajemenUserTabProps> = ({
  activeRole,
  activePegawai,
  allEmployees,
  currentUserNip,
  showToast
}) => {
  const safeToast = useCallback(
    (msg: string, type: 'success' | 'error' | 'info' = 'info') => {
      if (showToast) showToast(msg, type);
    },
    [showToast]
  );

  // Auth / Session Unlock state (when in-memory Bearer token is missing after full refresh)
  const [hasToken, setHasToken] = useState<boolean>(() => Boolean(getPppkSessionToken()));
  const [unlockIdentifier, setUnlockIdentifier] = useState<string>(
    () => (activePegawai?.nip || currentUserNip || '').trim()
  );
  const [unlockPassword, setUnlockPassword] = useState<string>('');
  const [showUnlockPassword, setShowUnlockPassword] = useState<boolean>(false);
  const [unlockLoading, setUnlockLoading] = useState<boolean>(false);
  const [unlockError, setUnlockError] = useState<string>('');

  // Data state
  const [users, setUsers] = useState<PPPKUserAccount[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [syncing, setSyncing] = useState<boolean>(false);
  const [loadError, setLoadError] = useState<string>('');

  // Filter & Pagination state
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [unitFilter, setUnitFilter] = useState<string>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<'ALL' | 'PPPK' | 'PNS'>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'AKTIF' | 'NONAKTIF'>('ALL');
  const [passwordFilter, setPasswordFilter] = useState<'ALL' | 'DEFAULT' | 'CHANGED'>('ALL');
  const [currentPage, setCurrentPage] = useState<number>(1);

  // Add User Modal state
  const [isAddModalOpen, setIsAddModalOpen] = useState<boolean>(false);
  const [addMode, setAddMode] = useState<'PEGAWAI' | 'MANUAL'>('PEGAWAI');
  const [pegawaiPickSearch, setPegawaiPickSearch] = useState<string>('');
  const [addForm, setAddForm] = useState<{
    nip: string;
    nama: string;
    jabatan: string;
    unitKerja: string;
    jenisPegawai: string;
    roleOverride: PPPKUserRoleOverride;
    status: PPPKUserStatus;
    password: string;
    mustChangePassword: boolean;
  }>({
    nip: '',
    nama: '',
    jabatan: '',
    unitKerja: 'Direktorat Jenderal Kekayaan Intelektual',
    jenisPegawai: 'PPPK',
    roleOverride: 'AUTO',
    status: 'AKTIF',
    password: '',
    mustChangePassword: true
  });
  const [addSubmitting, setAddSubmitting] = useState<boolean>(false);
  const [addError, setAddError] = useState<string>('');

  // Edit User Modal state
  const [editingUser, setEditingUser] = useState<PPPKUserAccount | null>(null);
  const [editForm, setEditForm] = useState<{
    nama: string;
    jabatan: string;
    unitKerja: string;
    jenisPegawai: string;
    roleOverride: PPPKUserRoleOverride;
    status: PPPKUserStatus;
    newPassword: string;
    mustChangePassword: boolean;
  }>({
    nama: '',
    jabatan: '',
    unitKerja: '',
    jenisPegawai: 'PPPK',
    roleOverride: 'AUTO',
    status: 'AKTIF',
    newPassword: '',
    mustChangePassword: false
  });
  const [showEditPassword, setShowEditPassword] = useState<boolean>(false);
  const [editSubmitting, setEditSubmitting] = useState<boolean>(false);
  const [editError, setEditError] = useState<string>('');

  // Confirm Dialog state (Reset Password / Delete User)
  const [confirmAction, setConfirmAction] = useState<{
    type: 'RESET_PASSWORD' | 'DELETE_USER';
    target: PPPKUserAccount;
  } | null>(null);
  const [confirmBusy, setConfirmBusy] = useState<boolean>(false);

  const loadDirectory = useCallback(async () => {
    if (!getPppkSessionToken()) {
      setHasToken(false);
      return;
    }
    setLoading(true);
    setLoadError('');
    try {
      let list = await fetchPppkUsers();
      // Auto-populate directory from employees fallback if server store started completely empty
      if (list.length === 0 && allEmployees.length > 0) {
        const synced = await syncPppkUsersFromPegawai(allEmployees);
        list = synced.users;
        if (synced.addedCount > 0) {
          safeToast(
            `${synced.addedCount} akun pegawai (PPPK & PNS) disinkronkan dengan sandi default.`,
            'success'
          );
        }
      }
      setUsers(list);
      setHasToken(true);
    } catch (err: any) {
      if (err?.status === 401 || err?.status === 403) {
        setHasToken(false);
        setUnlockError(
          err?.status === 403
            ? 'Sesi Anda tidak memiliki otoritas Administrator Evaluasi PPPK.'
            : 'Sesi otorisasi telah berakhir. Silakan verifikasi kata sandi Admin kembali.'
        );
      } else {
        setLoadError(err?.message || 'Gagal memuat daftar user Evaluasi PPPK.');
      }
    } finally {
      setLoading(false);
    }
  }, [allEmployees, safeToast]);

  useEffect(() => {
    if (getPppkSessionToken()) {
      setHasToken(true);
      loadDirectory();
    } else {
      setHasToken(false);
    }
  }, [loadDirectory]);

  useEffect(() => {
    if (!unlockIdentifier && (activePegawai?.nip || currentUserNip)) {
      setUnlockIdentifier((activePegawai?.nip || currentUserNip || '').trim());
    }
  }, [activePegawai?.nip, currentUserNip, unlockIdentifier]);

  const handleUnlockSession = async (e: React.FormEvent) => {
    e.preventDefault();
    setUnlockError('');
    const idClean = unlockIdentifier.trim();
    const pwClean = unlockPassword.trim();
    if (!idClean || !pwClean) {
      setUnlockError('Masukkan NIP / Username Admin dan kata sandi.');
      return;
    }
    setUnlockLoading(true);
    try {
      await loginEvaluasiPppk(idClean, pwClean);
      setUnlockPassword('');
      setHasToken(true);
      await loadDirectory();
      safeToast('Sesi manajemen user terverifikasi.', 'success');
    } catch (err: any) {
      setUnlockError(err?.message || 'Verifikasi kata sandi gagal.');
    } finally {
      setUnlockLoading(false);
    }
  };

  const handleSyncFromPegawai = async () => {
    setSyncing(true);
    try {
      let sourceEmployees: Pegawai[] = allEmployees;
      try {
        const fresh = await fetchPegawaiFromSheets(true);
        if (Array.isArray(fresh) && fresh.length > 0) {
          sourceEmployees = fresh;
        }
      } catch (sheetErr) {
        console.warn('Menggunakan daftar pegawai lokal saat sinkronisasi:', sheetErr);
      }
      const res = await syncPppkUsersFromPegawai(sourceEmployees);
      setUsers(res.users);
      safeToast(
        `Sinkronisasi selesai: ${res.addedCount} akun baru ditambahkan, ${res.updatedCount} profil diperbarui.`,
        'success'
      );
    } catch (err: any) {
      if (err?.status === 401) {
        setHasToken(false);
      }
      safeToast(err?.message || 'Gagal menyinkronkan data pegawai.', 'error');
    } finally {
      setSyncing(false);
    }
  };

  // KPI Counters
  const kpiStats = useMemo(() => {
    const total = users.length;
    const active = users.filter((u) => u.status === 'AKTIF').length;
    const inactive = users.filter((u) => u.status === 'NONAKTIF').length;
    const mustChange = users.filter((u) => u.mustChangePassword || u.isDefaultPassword).length;
    return { total, active, inactive, mustChange };
  }, [users]);

  // Unique unit options
  const unitOptions = useMemo(() => {
    const set = new Set<string>();
    users.forEach((u) => {
      const unit = (u.unitKerja || '').trim();
      if (unit) set.add(unit);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'id'));
  }, [users]);

  // Filtered list
  const filteredUsers = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    return users.filter((u) => {
      if (q) {
        const hay = `${u.nama} ${u.nip} ${u.jabatan} ${u.unitKerja}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (unitFilter !== 'ALL' && (u.unitKerja || '').trim() !== unitFilter) {
        return false;
      }
      if (categoryFilter === 'PPPK' && !(u.jenisPegawai || '').toUpperCase().includes('PPPK')) {
        return false;
      }
      if (categoryFilter === 'PNS' && (u.jenisPegawai || '').toUpperCase().includes('PPPK')) {
        return false;
      }
      if (statusFilter !== 'ALL' && u.status !== statusFilter) {
        return false;
      }
      if (passwordFilter === 'DEFAULT' && !u.mustChangePassword && !u.isDefaultPassword) {
        return false;
      }
      if (passwordFilter === 'CHANGED' && (u.mustChangePassword || u.isDefaultPassword)) {
        return false;
      }
      return true;
    });
  }, [users, searchQuery, unitFilter, categoryFilter, statusFilter, passwordFilter]);

  // Reset pagination when filters change
  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, unitFilter, categoryFilter, statusFilter, passwordFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredUsers.length / ITEMS_PER_PAGE));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedUsers = useMemo(() => {
    const start = (safePage - 1) * ITEMS_PER_PAGE;
    return filteredUsers.slice(start, start + ITEMS_PER_PAGE);
  }, [filteredUsers, safePage]);

  // Pegawai candidates not yet registered in pppkUsers (or previously deleted, ready for re-add)
  const registeredNipSet = useMemo(() => {
    return new Set(users.map((u) => (u.nip || '').replace(/\D/g, '') || u.nip.toUpperCase()));
  }, [users]);

  const availablePegawaiCandidates = useMemo(() => {
    const q = pegawaiPickSearch.toLowerCase().trim();
    return allEmployees
      .filter((emp) => {
        const key = (emp.nip || '').replace(/\D/g, '') || emp.nip.toUpperCase();
        if (!key || registeredNipSet.has(key)) return false;
        if (!q) return true;
        return `${emp.nama} ${emp.nip} ${emp.jabatan} ${emp.unitKerja}`.toLowerCase().includes(q);
      })
      .slice(0, 40);
  }, [allEmployees, registeredNipSet, pegawaiPickSearch]);

  const openAddModal = () => {
    setAddMode(availablePegawaiCandidates.length > 0 ? 'PEGAWAI' : 'MANUAL');
    setPegawaiPickSearch('');
    setAddError('');
    setAddForm({
      nip: '',
      nama: '',
      jabatan: '',
      unitKerja: 'Direktorat Jenderal Kekayaan Intelektual',
      jenisPegawai: 'PPPK',
      roleOverride: 'AUTO',
      status: 'AKTIF',
      password: '',
      mustChangePassword: true
    });
    setIsAddModalOpen(true);
  };

  const handleSelectPegawaiCandidate = (emp: Pegawai) => {
    setAddForm({
      nip: emp.nip,
      nama: emp.nama,
      jabatan: emp.jabatan || '-',
      unitKerja: emp.unitKerja || 'DJKI',
      jenisPegawai: emp.jenisPegawai || 'PNS',
      roleOverride: 'AUTO',
      status: 'AKTIF',
      password: '',
      mustChangePassword: true
    });
    setAddError('');
  };

  const handleCreateUserSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAddError('');
    const cleanNip = addForm.nip.replace(/\D/g, '') || addForm.nip.trim();
    if (!cleanNip || cleanNip.length < 4 || !addForm.nama.trim()) {
      setAddError('NIP dan Nama Lengkap wajib diisi.');
      return;
    }
    if (addForm.password.trim() && addForm.password.trim().length < 6) {
      setAddError('Kata sandi awal minimal 6 karakter (atau kosongkan untuk memakai sandi default).');
      return;
    }

    setAddSubmitting(true);
    try {
      const created = await createPppkUser({
        nip: cleanNip,
        nama: addForm.nama.trim(),
        jabatan: addForm.jabatan.trim() || '-',
        unitKerja: addForm.unitKerja.trim() || 'DJKI',
        jenisPegawai: addForm.jenisPegawai || 'PPPK',
        roleOverride: addForm.roleOverride,
        status: addForm.status,
        password: addForm.password.trim() || undefined,
        mustChangePassword: addForm.password.trim() ? addForm.mustChangePassword : true,
        source: addMode === 'PEGAWAI' ? 'PEGAWAI_SYNC' : 'MANUAL'
      });
      setUsers((prev) =>
        [...prev, created].sort((a, b) => a.nama.localeCompare(b.nama, 'id'))
      );
      setIsAddModalOpen(false);
      safeToast(`Akun ${created.nama} (${created.nip}) berhasil ditambahkan.`, 'success');
    } catch (err: any) {
      if (err?.status === 401) setHasToken(false);
      setAddError(err?.message || 'Gagal menambahkan user baru.');
    } finally {
      setAddSubmitting(false);
    }
  };

  const openEditModal = (u: PPPKUserAccount) => {
    setEditingUser(u);
    setEditError('');
    setShowEditPassword(false);
    setEditForm({
      nama: u.nama,
      jabatan: u.jabatan || '',
      unitKerja: u.unitKerja || '',
      jenisPegawai: u.jenisPegawai || 'PPPK',
      roleOverride: u.roleOverride || 'AUTO',
      status: u.status,
      newPassword: '',
      mustChangePassword: u.mustChangePassword
    });
  };

  const handleEditUserSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;
    setEditError('');

    if (!editForm.nama.trim()) {
      setEditError('Nama lengkap tidak boleh kosong.');
      return;
    }
    if (editForm.newPassword.trim() && editForm.newPassword.trim().length < 6) {
      setEditError('Kata sandi baru minimal 6 karakter.');
      return;
    }

    setEditSubmitting(true);
    try {
      const updated = await updatePppkUser(editingUser.nip, {
        nama: editForm.nama.trim(),
        jabatan: editForm.jabatan.trim() || '-',
        unitKerja: editForm.unitKerja.trim() || 'DJKI',
        jenisPegawai: editForm.jenisPegawai,
        roleOverride: editForm.roleOverride,
        status: editForm.status,
        password: editForm.newPassword.trim() || undefined,
        mustChangePassword: editForm.mustChangePassword
      });
      setUsers((prev) =>
        prev
          .map((item) => (item.nip === updated.nip ? updated : item))
          .sort((a, b) => a.nama.localeCompare(b.nama, 'id'))
      );
      setEditingUser(null);
      safeToast(`Data akun ${updated.nama} berhasil diperbarui.`, 'success');
    } catch (err: any) {
      if (err?.status === 401) setHasToken(false);
      setEditError(err?.message || 'Gagal menyimpan perubahan akun.');
    } finally {
      setEditSubmitting(false);
    }
  };

  const handleToggleStatusQuick = async (u: PPPKUserAccount) => {
    const nextStatus: PPPKUserStatus = u.status === 'AKTIF' ? 'NONAKTIF' : 'AKTIF';
    try {
      const updated = await togglePppkUserStatus(u.nip, nextStatus);
      setUsers((prev) => prev.map((item) => (item.nip === updated.nip ? updated : item)));
      safeToast(
        `Akun ${updated.nama} ${nextStatus === 'AKTIF' ? 'diaktifkan kembali' : 'dinonaktifkan'}.`,
        'success'
      );
    } catch (err: any) {
      if (err?.status === 401) setHasToken(false);
      safeToast(err?.message || 'Gagal mengubah status akun.', 'error');
    }
  };

  const handleExecuteConfirmAction = async () => {
    if (!confirmAction) return;
    setConfirmBusy(true);
    try {
      if (confirmAction.type === 'RESET_PASSWORD') {
        const updated = await resetPppkUserPassword(confirmAction.target.nip);
        setUsers((prev) => prev.map((item) => (item.nip === updated.nip ? updated : item)));
        safeToast(
          `Kata sandi ${updated.nama} direset ke sandi default (wajib ganti saat login berikutnya).`,
          'success'
        );
      } else {
        await deletePppkUser(confirmAction.target.nip);
        setUsers((prev) => prev.filter((item) => item.nip !== confirmAction.target.nip));
        safeToast(`Akun ${confirmAction.target.nama} berhasil dihapus dari direktori.`, 'success');
      }
      setConfirmAction(null);
    } catch (err: any) {
      if (err?.status === 401) setHasToken(false);
      safeToast(err?.message || 'Gagal mengeksekusi tindakan.', 'error');
    } finally {
      setConfirmBusy(false);
    }
  };

  if (activeRole !== 'ADMIN') {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center">
        <i className="bi bi-shield-lock text-3xl text-slate-400"></i>
        <h2 className="text-base font-bold text-slate-900 mt-3">Akses Terbatas</h2>
        <p className="text-xs text-slate-500 mt-1">
          Hanya Administrator SDM atau Editor berwenang yang dapat mengelola daftar user Evaluasi PPPK.
        </p>
      </div>
    );
  }

  // Session Unlock View if page was refreshed and in-memory token was cleared
  if (!hasToken) {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 max-w-xl mx-auto">
        <div className="flex items-start gap-4">
          <div className="w-11 h-11 rounded-xl bg-slate-900 text-white flex items-center justify-center text-lg shrink-0">
            <i className="bi bi-shield-lock-fill"></i>
          </div>
          <div className="min-w-0">
            <h2 className="text-lg font-bold text-slate-900 tracking-tight">
              Verifikasi Otoritas Manajemen User
            </h2>
            <p className="text-xs text-slate-600 mt-1 leading-relaxed">
              Demi keamanan akun pegawai dan kerahasiaan kredensial, sesi admin disimpan sementara di memori. Masukkan kembali kata sandi Admin Anda untuk membuka direktori user Evaluasi PPPK.
            </p>
          </div>
        </div>

        {unlockError && (
          <div className="mt-4 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium flex items-start gap-2">
            <i className="bi bi-exclamation-circle-fill shrink-0 mt-0.5"></i>
            <span>{unlockError}</span>
          </div>
        )}

        <form onSubmit={handleUnlockSession} className="mt-5 space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              NIP / Username Admin
            </label>
            <input
              type="text"
              value={unlockIdentifier}
              onChange={(e) => setUnlockIdentifier(e.target.value)}
              placeholder="Masukkan NIP atau username admin Portal SDM"
              disabled={unlockLoading}
              className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-sm text-slate-900 font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500"
              required
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Kata Sandi Admin
            </label>
            <div className="relative">
              <input
                type={showUnlockPassword ? 'text' : 'password'}
                value={unlockPassword}
                onChange={(e) => setUnlockPassword(e.target.value)}
                placeholder="Masukkan kata sandi Anda"
                disabled={unlockLoading}
                className="w-full pl-3.5 pr-10 py-2.5 bg-white border border-slate-300 rounded-xl text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500"
                required
              />
              <button
                type="button"
                onClick={() => setShowUnlockPassword(!showUnlockPassword)}
                aria-label={showUnlockPassword ? 'Sembunyikan sandi' : 'Lihat sandi'}
                className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <i className={`bi ${showUnlockPassword ? 'bi-eye-slash' : 'bi-eye'}`}></i>
              </button>
            </div>
          </div>

          <div className="pt-1 flex justify-end">
            <button
              type="submit"
              disabled={unlockLoading}
              className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold transition-colors flex items-center gap-2 cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              {unlockLoading ? (
                <>
                  <div className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin"></div>
                  <span>Memverifikasi...</span>
                </>
              ) : (
                <>
                  <i className="bi bi-unlock-fill"></i>
                  <span>Buka Manajemen User</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Header & Action Bar */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <h2 className="text-lg font-bold text-slate-900 tracking-tight">
            Manajemen User Evaluasi PPPK
          </h2>
          <p className="text-xs text-slate-600 leading-relaxed max-w-2xl">
            Direktori akun khusus Evaluasi PPPK (terpisah dari daftar user Portal SDM utama). Mencakup seluruh pegawai PPPK dan PNS calon Pejabat Penilai / Tim 360° dengan kewajiban mengganti sandi default saat login pertama.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={handleSyncFromPegawai}
            disabled={syncing || loading}
            className="px-4 py-2.5 bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 rounded-xl text-xs font-semibold transition-colors flex items-center gap-2 cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <i className={`bi bi-arrow-repeat ${syncing ? 'animate-spin' : ''}`}></i>
            <span>{syncing ? 'Menyinkronkan...' : 'Sinkronkan Data Pegawai'}</span>
          </button>

          <button
            type="button"
            onClick={openAddModal}
            className="px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold transition-colors flex items-center gap-2 cursor-pointer whitespace-nowrap shrink-0"
          >
            <i className="bi bi-person-plus-fill"></i>
            <span>Tambah User</span>
          </button>
        </div>
      </div>

      {/* 4-Column KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <div className="text-xs font-medium text-slate-500">Total Akun Terdaftar</div>
          <div className="mt-1.5 text-2xl font-bold text-slate-900 tabular-nums">
            {kpiStats.total}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">Pegawai PPPK &amp; PNS</div>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <div className="text-xs font-medium text-slate-500">Akun Aktif</div>
          <div className="mt-1.5 text-2xl font-bold text-emerald-700 tabular-nums">
            {kpiStats.active}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">Dapat masuk ke modul</div>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <div className="text-xs font-medium text-slate-500">Akun Nonaktif</div>
          <div className="mt-1.5 text-2xl font-bold text-rose-700 tabular-nums">
            {kpiStats.inactive}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">Akses diblokir sementara</div>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <div className="text-xs font-medium text-slate-500">Belum Ganti Sandi Default</div>
          <div className="mt-1.5 text-2xl font-bold text-amber-700 tabular-nums">
            {kpiStats.mustChange}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">Wajib ubah saat login</div>
        </div>
      </div>

      {/* Main Directory Table Container */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        {/* Search & Filters Toolbar */}
        <div className="p-4 border-b border-slate-200 grid grid-cols-1 md:grid-cols-12 gap-3 items-center">
          <div className="md:col-span-4 relative">
            <i className="bi bi-search absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 text-xs"></i>
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari nama, NIP, jabatan, atau unit..."
              className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:bg-white focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500"
            />
          </div>

          <div className="md:col-span-3">
            <select
              value={unitFilter}
              onChange={(e) => setUnitFilter(e.target.value)}
              aria-label="Filter Unit Kerja"
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-none focus:bg-white focus:ring-2 focus:ring-indigo-500"
            >
              <option value="ALL">Semua Unit Kerja</option>
              {unitOptions.map((unit) => (
                <option key={unit} value={unit}>
                  {unit}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-5 flex flex-wrap items-center gap-2 justify-start md:justify-end">
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value as any)}
              aria-label="Filter Kategori Pegawai"
              className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-none focus:bg-white focus:ring-2 focus:ring-indigo-500"
            >
              <option value="ALL">PPPK &amp; PNS</option>
              <option value="PPPK">Hanya PPPK</option>
              <option value="PNS">Hanya PNS</option>
            </select>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as any)}
              aria-label="Filter Status Akun"
              className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-none focus:bg-white focus:ring-2 focus:ring-indigo-500"
            >
              <option value="ALL">Semua Status</option>
              <option value="AKTIF">Aktif</option>
              <option value="NONAKTIF">Nonaktif</option>
            </select>

            <select
              value={passwordFilter}
              onChange={(e) => setPasswordFilter(e.target.value as any)}
              aria-label="Filter Status Kata Sandi"
              className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-none focus:bg-white focus:ring-2 focus:ring-indigo-500"
            >
              <option value="ALL">Semua Sandi</option>
              <option value="DEFAULT">Sandi Default / Wajib Ganti</option>
              <option value="CHANGED">Sudah Sandi Pribadi</option>
            </select>
          </div>
        </div>

        {/* Error State */}
        {loadError && (
          <div className="p-6 text-center space-y-3">
            <div className="text-xs font-semibold text-rose-700">{loadError}</div>
            <button
              type="button"
              onClick={loadDirectory}
              className="px-4 py-2 bg-slate-900 text-white rounded-xl text-xs font-semibold cursor-pointer"
            >
              Muat Ulang Daftar
            </button>
          </div>
        )}

        {/* Loading Skeleton */}
        {!loadError && loading && (
          <div className="divide-y divide-slate-100">
            {[1, 2, 3, 4, 5].map((idx) => (
              <div key={idx} className="px-4 py-3.5 flex items-center justify-between gap-4 animate-pulse">
                <div className="space-y-1.5 flex-1">
                  <div className="h-3.5 w-48 bg-slate-200 rounded"></div>
                  <div className="h-3 w-32 bg-slate-100 rounded"></div>
                </div>
                <div className="h-3.5 w-40 bg-slate-100 rounded hidden md:block"></div>
                <div className="h-6 w-24 bg-slate-100 rounded"></div>
              </div>
            ))}
          </div>
        )}

        {/* Empty State */}
        {!loadError && !loading && filteredUsers.length === 0 && (
          <div className="p-10 text-center space-y-3">
            <i className="bi bi-people text-3xl text-slate-300"></i>
            <div className="text-sm font-semibold text-slate-800">
              {users.length === 0
                ? 'Direktori User Evaluasi PPPK Masih Kosong'
                : 'Tidak Ada User yang Cocok dengan Filter'}
            </div>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              {users.length === 0
                ? 'Klik Sinkronkan Data Pegawai untuk menarik seluruh data pegawai PPPK dan PNS secara otomatis.'
                : 'Ubah kata kunci pencarian atau reset filter untuk melihat daftar akun lainnya.'}
            </p>
            {users.length === 0 ? (
              <button
                type="button"
                onClick={handleSyncFromPegawai}
                disabled={syncing}
                className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold cursor-pointer"
              >
                Sinkronkan Data Pegawai Sekarang
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setUnitFilter('ALL');
                  setCategoryFilter('ALL');
                  setStatusFilter('ALL');
                  setPasswordFilter('ALL');
                }}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-semibold cursor-pointer"
              >
                Reset Filter
              </button>
            )}
          </div>
        )}

        {/* Data Table */}
        {!loadError && !loading && filteredUsers.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600">
                  <th className="py-3 px-4 w-12">No</th>
                  <th className="py-3 px-4">Pegawai &amp; NIP</th>
                  <th className="py-3 px-4">Jabatan &amp; Unit Kerja</th>
                  <th className="py-3 px-4">Kategori</th>
                  <th className="py-3 px-4">Peran Evaluasi</th>
                  <th className="py-3 px-4">Status Akun &amp; Sandi</th>
                  <th className="py-3 px-4 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {paginatedUsers.map((u, idx) => {
                  const rowNum = (safePage - 1) * ITEMS_PER_PAGE + idx + 1;
                  const isPppk = (u.jenisPegawai || '').toUpperCase().includes('PPPK');
                  const needsPasswordChange = Boolean(u.mustChangePassword || u.isDefaultPassword);
                  return (
                    <tr key={u.nip} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-3 px-4 text-slate-500 font-mono tabular-nums align-top">
                        {rowNum}
                      </td>
                      <td className="py-3 px-4 align-top min-w-[200px]">
                        <div className="font-semibold text-slate-900">{u.nama}</div>
                        <div className="text-[11px] font-mono text-slate-500 tabular-nums mt-0.5">
                          {u.nip}
                        </div>
                      </td>
                      <td className="py-3 px-4 align-top min-w-[220px]">
                        <div className="text-slate-800 font-medium">{u.jabatan || '-'}</div>
                        <div className="text-[11px] text-slate-500 mt-0.5">{u.unitKerja || '-'}</div>
                      </td>
                      <td className="py-3 px-4 align-top whitespace-nowrap">
                        <span className={`font-semibold ${isPppk ? 'text-indigo-700' : 'text-slate-700'}`}>
                          {isPppk ? 'PPPK' : u.jenisPegawai || 'PNS'}
                        </span>
                      </td>
                      <td className="py-3 px-4 align-top whitespace-nowrap">
                        <span
                          className={`font-medium ${
                            u.roleOverride === 'ADMIN'
                              ? 'text-purple-700 font-semibold'
                              : u.roleOverride === 'AUTO'
                              ? 'text-slate-600'
                              : 'text-blue-700 font-semibold'
                          }`}
                        >
                          {getRoleOverrideLabel(u.roleOverride)}
                        </span>
                      </td>
                      <td className="py-3 px-4 align-top min-w-[180px]">
                        <div className="flex flex-col gap-0.5">
                          <span
                            className={`font-semibold inline-flex items-center gap-1 ${
                              u.status === 'AKTIF' ? 'text-emerald-700' : 'text-rose-700'
                            }`}
                          >
                            <i
                              className={`bi ${
                                u.status === 'AKTIF' ? 'bi-check-circle-fill' : 'bi-slash-circle-fill'
                              }`}
                            ></i>
                            <span>{u.status === 'AKTIF' ? 'Aktif' : 'Nonaktif'}</span>
                          </span>
                          <span
                            className={`text-[11px] ${
                              needsPasswordChange ? 'text-amber-700 font-medium' : 'text-slate-500'
                            }`}
                          >
                            {needsPasswordChange ? 'Sandi default · Wajib ganti' : 'Sandi pribadi aktif'}
                          </span>
                        </div>
                      </td>
                      <td className="py-3 px-4 align-top text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditModal(u)}
                            className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                            title="Edit Profil, Peran & Kata Sandi"
                          >
                            Edit
                          </button>

                          <button
                            type="button"
                            onClick={() =>
                              setConfirmAction({ type: 'RESET_PASSWORD', target: u })
                            }
                            className="px-2.5 py-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                            title="Reset Kata Sandi ke Default (wajib ganti saat login)"
                          >
                            Reset Sandi
                          </button>

                          <button
                            type="button"
                            onClick={() => handleToggleStatusQuick(u)}
                            className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 border ${
                              u.status === 'AKTIF'
                                ? 'bg-white hover:bg-rose-50 text-rose-700 border-rose-200'
                                : 'bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border-emerald-200'
                            }`}
                          >
                            {u.status === 'AKTIF' ? 'Nonaktifkan' : 'Aktifkan'}
                          </button>

                          <button
                            type="button"
                            onClick={() =>
                              setConfirmAction({ type: 'DELETE_USER', target: u })
                            }
                            aria-label={`Hapus user ${u.nama}`}
                            className="px-2 py-1.5 rounded-lg bg-white hover:bg-rose-50 text-rose-600 border border-slate-200 hover:border-rose-200 text-[11px] transition-colors cursor-pointer"
                            title="Hapus User"
                          >
                            <i className="bi bi-trash"></i>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination Footer */}
        {!loadError && !loading && filteredUsers.length > 0 && (
          <div className="px-4 py-3 border-t border-slate-200 bg-slate-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-slate-600">
            <div className="tabular-nums">
              Menampilkan{' '}
              <span className="font-semibold text-slate-900">
                {(safePage - 1) * ITEMS_PER_PAGE + 1}
              </span>
              {'–'}
              <span className="font-semibold text-slate-900">
                {Math.min(safePage * ITEMS_PER_PAGE, filteredUsers.length)}
              </span>{' '}
              dari{' '}
              <span className="font-semibold text-slate-900">{filteredUsers.length}</span> akun
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-700 font-semibold hover:bg-slate-50 disabled:opacity-40 cursor-pointer whitespace-nowrap shrink-0"
              >
                Sebelumnya
              </button>
              <span className="px-2.5 font-mono tabular-nums text-slate-700">
                Hal {safePage} / {totalPages}
              </span>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-700 font-semibold hover:bg-slate-50 disabled:opacity-40 cursor-pointer whitespace-nowrap shrink-0"
              >
                Berikutnya
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Modal: Tambah User */}
      {isAddModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900">Tambah User Evaluasi PPPK</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Pilih dari daftar Master Pegawai atau input manual untuk akun di luar daftar.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsAddModalOpen(false)}
                aria-label="Tutup modal"
                className="p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <i className="bi bi-x-lg"></i>
              </button>
            </div>

            <form onSubmit={handleCreateUserSubmit} className="overflow-y-auto p-6 space-y-4">
              {/* Source Mode Segmented Tabs */}
              <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl w-fit">
                <button
                  type="button"
                  onClick={() => setAddMode('PEGAWAI')}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    addMode === 'PEGAWAI'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Pilih dari Master Pegawai ({availablePegawaiCandidates.length})
                </button>
                <button
                  type="button"
                  onClick={() => setAddMode('MANUAL')}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    addMode === 'MANUAL'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Input Manual
                </button>
              </div>

              {addMode === 'PEGAWAI' && (
                <div className="space-y-2 border border-slate-200 rounded-xl p-3 bg-slate-50">
                  <input
                    type="text"
                    value={pegawaiPickSearch}
                    onChange={(e) => setPegawaiPickSearch(e.target.value)}
                    placeholder="Ketik nama atau NIP pegawai yang belum terdaftar..."
                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                  <div className="max-h-40 overflow-y-auto divide-y divide-slate-200 bg-white border border-slate-200 rounded-lg">
                    {availablePegawaiCandidates.length === 0 ? (
                      <div className="p-3 text-xs text-slate-500 text-center">
                        Seluruh data master pegawai sudah terdaftar atau tidak ditemukan kecocokan.
                      </div>
                    ) : (
                      availablePegawaiCandidates.map((emp) => (
                        <button
                          key={emp.nip}
                          type="button"
                          onClick={() => handleSelectPegawaiCandidate(emp)}
                          className={`w-full text-left px-3 py-2 text-xs hover:bg-indigo-50 transition-colors flex items-center justify-between gap-2 cursor-pointer ${
                            addForm.nip === emp.nip ? 'bg-indigo-50 font-semibold' : ''
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="text-slate-900 truncate">{emp.nama}</div>
                            <div className="text-[11px] text-slate-500 truncate">
                              {emp.nip} · {emp.unitKerja}
                            </div>
                          </div>
                          <span className="text-[11px] font-semibold text-indigo-700 shrink-0">
                            {(emp.jenisPegawai || 'PNS').toUpperCase().includes('PPPK') ? 'PPPK' : 'PNS'}
                          </span>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )}

              {addError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium">
                  {addError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">NIP *</label>
                  <input
                    type="text"
                    value={addForm.nip}
                    onChange={(e) => setAddForm({ ...addForm, nip: e.target.value })}
                    placeholder="18 digit NIP"
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Nama Lengkap *
                  </label>
                  <input
                    type="text"
                    value={addForm.nama}
                    onChange={(e) => setAddForm({ ...addForm, nama: e.target.value })}
                    placeholder="Nama lengkap dengan gelar"
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Jabatan</label>
                  <input
                    type="text"
                    value={addForm.jabatan}
                    onChange={(e) => setAddForm({ ...addForm, jabatan: e.target.value })}
                    placeholder="Nama jabatan"
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Unit Kerja</label>
                  <input
                    type="text"
                    value={addForm.unitKerja}
                    onChange={(e) => setAddForm({ ...addForm, unitKerja: e.target.value })}
                    placeholder="Direktorat / Bagian"
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Kategori Pegawai
                  </label>
                  <select
                    value={addForm.jenisPegawai}
                    onChange={(e) => setAddForm({ ...addForm, jenisPegawai: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    <option value="PPPK">PPPK</option>
                    <option value="PNS">PNS</option>
                    <option value="CPNS">CPNS</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Peran Evaluasi PPPK
                  </label>
                  <select
                    value={addForm.roleOverride}
                    onChange={(e) =>
                      setAddForm({ ...addForm, roleOverride: e.target.value as PPPKUserRoleOverride })
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    {ROLE_OVERRIDE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Kata Sandi Awal (Opsional)
                  </label>
                  <input
                    type="password"
                    value={addForm.password}
                    onChange={(e) => setAddForm({ ...addForm, password: e.target.value })}
                    placeholder="Kosongkan untuk pakai sandi default"
                    autoComplete="new-password"
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                  <p className="text-[11px] text-slate-500 mt-1">
                    Jika dikosongkan, akun menggunakan kata sandi default dan wajib mengganti saat login pertama.
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Status Akun</label>
                  <select
                    value={addForm.status}
                    onChange={(e) =>
                      setAddForm({ ...addForm, status: e.target.value as PPPKUserStatus })
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    <option value="AKTIF">Aktif</option>
                    <option value="NONAKTIF">Nonaktif</option>
                  </select>
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={addForm.password.trim() ? addForm.mustChangePassword : true}
                  disabled={!addForm.password.trim()}
                  onChange={(e) => setAddForm({ ...addForm, mustChangePassword: e.target.checked })}
                  className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                />
                <span>Wajib mengganti kata sandi baru saat login pertama</span>
              </label>

              <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setIsAddModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={addSubmitting}
                  className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  {addSubmitting ? 'Menyimpan...' : 'Simpan User Baru'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Edit User */}
      {editingUser && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl shadow-2xl w-full max-w-xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900">Edit User Evaluasi PPPK</h3>
                <p className="text-xs text-slate-500 font-mono tabular-nums mt-0.5">
                  NIP: {editingUser.nip}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingUser(null)}
                aria-label="Tutup modal edit"
                className="p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <i className="bi bi-x-lg"></i>
              </button>
            </div>

            <form onSubmit={handleEditUserSubmit} className="overflow-y-auto p-6 space-y-4">
              {editError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium">
                  {editError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Nama Lengkap *
                  </label>
                  <input
                    type="text"
                    value={editForm.nama}
                    onChange={(e) => setEditForm({ ...editForm, nama: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Jabatan</label>
                  <input
                    type="text"
                    value={editForm.jabatan}
                    onChange={(e) => setEditForm({ ...editForm, jabatan: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Unit Kerja</label>
                  <input
                    type="text"
                    value={editForm.unitKerja}
                    onChange={(e) => setEditForm({ ...editForm, unitKerja: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Kategori Pegawai
                  </label>
                  <select
                    value={editForm.jenisPegawai}
                    onChange={(e) => setEditForm({ ...editForm, jenisPegawai: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    <option value="PPPK">PPPK</option>
                    <option value="PNS">PNS</option>
                    <option value="CPNS">CPNS</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Status Akun</label>
                  <select
                    value={editForm.status}
                    onChange={(e) =>
                      setEditForm({ ...editForm, status: e.target.value as PPPKUserStatus })
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    <option value="AKTIF">Aktif</option>
                    <option value="NONAKTIF">Nonaktif</option>
                  </select>
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Peran Evaluasi PPPK
                  </label>
                  <select
                    value={editForm.roleOverride}
                    onChange={(e) =>
                      setEditForm({
                        ...editForm,
                        roleOverride: e.target.value as PPPKUserRoleOverride
                      })
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    {ROLE_OVERRIDE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                  <p className="text-[11px] text-slate-500 mt-1">
                    {ROLE_OVERRIDE_OPTIONS.find((o) => o.value === editForm.roleOverride)?.helper}
                  </p>
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Ubah Kata Sandi (Opsional)
                  </label>
                  <div className="relative">
                    <input
                      type={showEditPassword ? 'text' : 'password'}
                      value={editForm.newPassword}
                      onChange={(e) => setEditForm({ ...editForm, newPassword: e.target.value })}
                      placeholder="Kosongkan jika tidak ingin mengubah kata sandi saat ini"
                      autoComplete="new-password"
                      className="w-full pl-3 pr-10 py-2 border border-slate-300 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                    <button
                      type="button"
                      onClick={() => setShowEditPassword(!showEditPassword)}
                      aria-label={showEditPassword ? 'Sembunyikan sandi' : 'Lihat sandi'}
                      className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-400 hover:text-slate-700 cursor-pointer"
                    >
                      <i className={`bi ${showEditPassword ? 'bi-eye-slash' : 'bi-eye'}`}></i>
                    </button>
                  </div>
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={editForm.mustChangePassword}
                  onChange={(e) =>
                    setEditForm({ ...editForm, mustChangePassword: e.target.checked })
                  }
                  className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                />
                <span>Wajibkan user mengganti kata sandi saat login berikutnya</span>
              </label>

              <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setEditingUser(null)}
                  className="px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={editSubmitting}
                  className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  {editSubmitting ? 'Menyimpan...' : 'Simpan Perubahan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Confirmation Dialog */}
      {confirmAction && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl shadow-2xl w-full max-w-md p-6 space-y-4">
            <div className="flex items-start gap-3">
              <div
                className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                  confirmAction.type === 'DELETE_USER'
                    ? 'bg-rose-100 text-rose-700'
                    : 'bg-amber-100 text-amber-700'
                }`}
              >
                <i
                  className={`bi ${
                    confirmAction.type === 'DELETE_USER'
                      ? 'bi-trash-fill'
                      : 'bi-key-fill'
                  } text-lg`}
                ></i>
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  {confirmAction.type === 'DELETE_USER'
                    ? 'Hapus User dari Direktori?'
                    : 'Reset Kata Sandi ke Default?'}
                </h3>
                <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                  {confirmAction.type === 'DELETE_USER'
                    ? `Akun ${confirmAction.target.nama} (${confirmAction.target.nip}) akan dihapus dari daftar user Evaluasi PPPK dan tidak akan dibuat ulang secara otomatis saat sinkronisasi pegawai.`
                    : `Kata sandi ${confirmAction.target.nama} (${confirmAction.target.nip}) akan dikembalikan ke sandi default dan pegawai wajib membuat kata sandi baru saat login berikutnya.`}
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                disabled={confirmBusy}
                onClick={() => setConfirmAction(null)}
                className="px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={confirmBusy}
                onClick={handleExecuteConfirmAction}
                className={`px-4 py-2 rounded-xl text-white text-xs font-bold cursor-pointer disabled:opacity-50 ${
                  confirmAction.type === 'DELETE_USER'
                    ? 'bg-rose-600 hover:bg-rose-700'
                    : 'bg-amber-600 hover:bg-amber-700'
                }`}
              >
                {confirmBusy
                  ? 'Memproses...'
                  : confirmAction.type === 'DELETE_USER'
                  ? 'Ya, Hapus Akun'
                  : 'Ya, Reset Sandi'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
