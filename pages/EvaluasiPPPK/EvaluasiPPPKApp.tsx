import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { useAuth } from '../../AuthContext';
import {
  PPPKEvaluation,
  EvaluationPeriod,
  PPPKPenugasanPenilai,
  Pegawai,
  BehaviorAspect,
  BehaviorAssessment,
  PPPKConfigSettings
} from '../../types';
import {
  initializePPPKEvaluationData,
  getEvaluationPeriods,
  getPPPKEvaluations,
  getBehaviorAspects,
  getPPPKSettings,
  savePPPKSettings,
  getPPPKLogs,
  createOrUpdateEvaluation,
  recalculateEvaluation,
  finalizeEvaluation,
  requestCorrection,
  approveCorrection,
  deleteEvaluation,
  saveEvaluationPeriod,
  deleteEvaluationPeriod,
  saveBehaviorAspect,
  deleteBehaviorAspect,
  saveBehaviorAssessment,
  getPPPKEmployees,
  getEvaluationAssignments,
  getAllEmployees
} from '../../services/pppkEvaluationService';
import {
  getPenugasanPenilaiList,
  getMasterPeriodePenilaian,
  saveMasterPeriodePenilaian,
  deleteMasterPeriodePenilaian,
  isSameNip
} from '../../services/pppkPenilaianModuleService';

// Layout & Login
import { EvaluasiPPPKLayout } from './EvaluasiPPPKLayout';
import { EvaluasiPPPKLoginPage } from './EvaluasiPPPKLoginPage';
import { EvaluasiPPPKCorrectionTab } from './EvaluasiPPPKCorrectionTab';
import { EvaluasiPPPKAuditTab } from './EvaluasiPPPKAuditTab';

// 10 Enterprise Submenus
import { RoleAndPeriodSelectorBar, SimRole } from '../../components/pppk/penilaian/RoleAndPeriodSelectorBar';
import { PPPKDashboardTab as PPPKEnterpriseDashboardTab } from '../../components/pppk/penilaian/PPPKDashboardTab';
import { PPPKPenetapanPenilaiTab } from '../../components/pppk/penilaian/PPPKPenetapanPenilaiTab';
import { PPPKPenilaianHasilKerjaTab } from '../../components/pppk/penilaian/PPPKPenilaianHasilKerjaTab';
import { PPPKPenilaianPerilakuTab } from '../../components/pppk/penilaian/PPPKPenilaianPerilakuTab';
import { PPPKPenilaianKehadiranTab } from '../../components/pppk/penilaian/PPPKPenilaianKehadiranTab';
import { PPPKHasilPenilaianTab } from '../../components/pppk/penilaian/PPPKHasilPenilaianTab';
import { PPPKFinalisasiTab } from '../../components/pppk/penilaian/PPPKFinalisasiTab';
import { PPPKRiwayatPenilaianTab } from '../../components/pppk/penilaian/PPPKRiwayatPenilaianTab';
import { PPPKLaporanTab } from '../../components/pppk/penilaian/PPPKLaporanTab';
import { PPPKPengaturanPeriodeTab } from '../../components/pppk/penilaian/PPPKPengaturanPeriodeTab';
import { PPPKManajemenUserTab } from '../../components/pppk/penilaian/PPPKManajemenUserTab';
import {
  getPppkSessionToken,
  clearPppkSessionToken,
  fetchPppkSessionMe,
  changePppkPassword,
  loginEvaluasiPppk
} from '../../services/pppkUserService';

export const EvaluasiPPPKApp: React.FC = () => {
  const { user, logout, updateUser, isAuthenticated, isSuperadmin } = useAuth();

  // Load employee master list and periods
  const [allEmployees, setAllEmployees] = useState<Pegawai[]>(() => getAllEmployees());
  const [enterprisePeriods, setEnterprisePeriods] = useState<EvaluationPeriod[]>(() => getMasterPeriodePenilaian());
  const [selectedPeriodId, setSelectedPeriodId] = useState<string>('PERIOD-2026-I');
  const [assignments, setAssignments] = useState<PPPKPenugasanPenilai[]>(() => getPenugasanPenilaiList());
  const [selectedAssignmentId, setSelectedAssignmentId] = useState<string | undefined>(undefined);
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' | 'info' } | null>(null);

  const showToast = useCallback((message: string, type: 'success' | 'error' | 'info' = 'info') => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 4500);
  }, []);

  // Sync data initialization
  useEffect(() => {
    try {
      initializePPPKEvaluationData();
      setEnterprisePeriods(getMasterPeriodePenilaian());
      setAssignments(getPenugasanPenilaiList());
      setAllEmployees(getAllEmployees());
    } catch (e) {
      console.warn("Init data warning in EvaluasiPPPKApp:", e);
    }
  }, []);

  // Admin/Editor Simulation / Role Preview Mode (for viewing Dashboard Penilai / 360 / PPPK)
  const isUserSuperadmin = Boolean(
    isSuperadmin ||
    user?.role === 'Superadmin' ||
    (Array.isArray(user?.roles) && user.roles.includes('Superadmin'))
  );
  const isPortalAdminOrEditor = Boolean(
    isUserSuperadmin ||
    user?.role === 'Admin SDM' ||
    user?.role === 'Admin' ||
    user?.role === 'Administrator' ||
    user?.role === 'Editor' ||
    (Array.isArray(user?.roles) && (
      user.roles.includes('Superadmin') ||
      user.roles.includes('Admin SDM') ||
      user.roles.includes('Admin') ||
      user.roles.includes('Editor') ||
      user.roles.includes('Admin Perencanaan & Layanan') ||
      user.roles.includes('Admin Pengelolaan Karier') ||
      user.roles.includes('Admin Pengembangan Kompetensi')
    ))
  );
  const isAdministratorOrEditor = Boolean(
    isPortalAdminOrEditor ||
    user?.pppkRoleOverride === 'ADMIN'
  );
  const [isSimulationMode, setIsSimulationMode] = useState<boolean>(false);
  const isSimulationActive = isAdministratorOrEditor && isSimulationMode;
  const [simRole, setSimRole] = useState<SimRole>('PEJABAT_PENILAI');
  const [simPegawai, setSimPegawai] = useState<Pegawai | null>(null);

  // Authentically resolve realPegawai (NO DUMMY NIP 198801012015031001, NO DUMMY USER-ADMIN)
  const { realPegawai, isUnlinkedPegawai } = useMemo(() => {
    if (!user) return { realPegawai: null, isUnlinkedPegawai: false };

    const cleanUserNip = (user.nip || '').replace(/\D/g, '');
    const matched = allEmployees.find(e => {
      const cleanEmpNip = (e.nip || '').replace(/\D/g, '');
      if (cleanUserNip && cleanEmpNip && cleanUserNip === cleanEmpNip) return true;
      if (user.id && (e.id === user.id || e.nip === user.id)) return true;
      if (user.name && e.nama && (
        e.nama.toLowerCase().trim() === user.name.toLowerCase().trim()
      )) return true;
      return false;
    });

    if (matched) {
      return { realPegawai: matched, isUnlinkedPegawai: false };
    }

    // Explicitly unlinked: Do NOT invent fake NIP or role
    return {
      realPegawai: {
        id: user.id || user.nip || 'UNLINKED',
        nip: user.nip || '',
        nama: user.name || 'Pengguna Belum Terhubung',
        jabatan: user.role || 'Staf',
        unitKerja: 'Direktorat Jenderal Kekayaan Intelektual',
        jenisPegawai: (user.role && user.role.toLowerCase().includes('pppk')) ? 'PPPK' : 'PNS',
        status: 'Aktif'
      } as Pegawai,
      isUnlinkedPegawai: true
    };
  }, [allEmployees, user]);

  // Authentically derive realRoles from verified data and assignments
  // NO keyword guessing on 'direktur' / 'ketua tim' / 'koordinator'
  const realRoles = useMemo<SimRole[]>(() => {
    if (!user) return [];
    const roles: SimRole[] = [];
    const userNip = realPegawai?.nip || user?.nip || '';

    // 1. Administrator SDM / Editor / Admin Evaluasi PPPK
    if (isAdministratorOrEditor) {
      roles.push('ADMIN');
    }

    // Explicit role override from Evaluasi PPPK User Management
    if (user?.pppkRoleOverride === 'PEJABAT_PENILAI') {
      roles.push('PEJABAT_PENILAI');
    } else if (user?.pppkRoleOverride === 'PPPK_DINILAI') {
      roles.push('PPPK_DINILAI');
    }

    // 2. Pejabat Penilai Kinerja (Atasan Langsung)
    // Strictly derived from assignments database where user is assigned as pejabatPenilaiId
    const hasAssignedPppk = assignments.some(a =>
      a && (isSameNip(a.pejabatPenilaiId, userNip) || isSameNip(a.pejabatPenilaiNip, userNip))
    );
    if (hasAssignedPppk) {
      roles.push('PEJABAT_PENILAI');
    }

    // 3. Pegawai PPPK yang Dinilai
    // Strictly derived from employee category or being the subject pppkDinilaiId in assignments
    const isPppkEmployee = Boolean(
      (realPegawai?.jenisPegawai || (realPegawai as any)?.status || '').toUpperCase().includes('PPPK') ||
      assignments.some(a => a && (isSameNip(a.pppkDinilaiId, userNip) || isSameNip(a.pppkNip, userNip)))
    );
    if (isPppkEmployee) {
      roles.push('PPPK_DINILAI');
    }

    // 4. Penilai Eksternal (Rekan Kerja PNS)
    const isRekanPns = assignments.some(a =>
      a && (isSameNip(a.rekanPnsId, userNip) || isSameNip(a.rekanPnsNip, userNip))
    );
    if (isRekanPns) {
      roles.push('PNS_PENILAI');
    }

    // 5. Penilai Eksternal (Rekan Kerja PPPK)
    const isRekanPppk = assignments.some(a =>
      a && (isSameNip(a.rekanPppkId, userNip) || isSameNip(a.rekanPppkNip, userNip))
    );
    if (isRekanPppk) {
      roles.push('PPPK_PENILAI');
    }

    // Fallback if no specific role matched:
    if (roles.length === 0) {
      if (isAdministratorOrEditor) {
        roles.push('ADMIN');
      } else if (isPppkEmployee) {
        roles.push('PPPK_DINILAI');
      } else {
        // If employee is PNS but not yet assigned as supervisor, set PEJABAT_PENILAI as viewer
        roles.push('PEJABAT_PENILAI');
      }
    }

    return Array.from(new Set(roles));
  }, [realPegawai, user, isAdministratorOrEditor, assignments]);

  // Selected active role
  const [selectedRealRole, setSelectedRealRole] = useState<SimRole | null>(null);

  const effectiveRealRole: SimRole = useMemo(() => {
    if (selectedRealRole && realRoles.includes(selectedRealRole)) {
      return selectedRealRole;
    }
    return realRoles[0] || 'PPPK_DINILAI';
  }, [selectedRealRole, realRoles]);

  const activeRole: SimRole = isSimulationActive ? simRole : effectiveRealRole;
  const activePegawai: Pegawai | null = isSimulationActive ? simPegawai : realPegawai;

  // Active Tab & URL syncing
  const getInitialTabFromUrl = (): string => {
    const path = window.location.pathname.toLowerCase();
    if (path.includes('manajemen-user')) return 'manajemen-user';
    if (path.includes('penetapan')) return 'penetapan-penilai';
    if (path.includes('hasil-kerja')) return 'penilaian-hasil-kerja';
    if (path.includes('perilaku')) return 'penilaian-perilaku';
    if (path.includes('kehadiran')) return 'penilaian-kehadiran';
    if (path.includes('hasil-penilaian')) return 'hasil-penilaian';
    if (path.includes('finalisasi')) return 'finalisasi';
    if (path.includes('riwayat')) return 'riwayat-penilaian';
    if (path.includes('laporan')) return 'laporan';
    if (path.includes('pengaturan')) return 'pengaturan-periode';
    if (path.includes('koreksi')) return 'koreksi';
    if (path.includes('audit')) return 'audit-log';
    return 'dashboard';
  };

  const [activeTab, setActiveTab] = useState<string>(getInitialTabFromUrl);

  const isPppkDinilaiRole = activeRole === 'PPPK_DINILAI' || activeRole === 'PPPK';
  const restrictedForPppkDinilai = ['hasil-penilaian', 'finalisasi', 'riwayat-penilaian', 'penilaian-perilaku', 'laporan', 'manajemen-user', 'pengaturan-periode', 'koreksi', 'audit-log'];
  const adminOnlyTabs = ['manajemen-user', 'pengaturan-periode', 'koreksi', 'audit-log'];

  React.useEffect(() => {
    if (
      (isPppkDinilaiRole && restrictedForPppkDinilai.includes(activeTab)) ||
      (activeRole !== 'ADMIN' && adminOnlyTabs.includes(activeTab))
    ) {
      setActiveTab('dashboard');
      try {
        window.history.replaceState(null, '', '/EvaluasiPPPK');
      } catch (e) {}
    }
  }, [isPppkDinilaiRole, activeRole, activeTab]);

  const handleSelectTab = (tabId: string) => {
    if (
      (isPppkDinilaiRole && restrictedForPppkDinilai.includes(tabId)) ||
      (activeRole !== 'ADMIN' && adminOnlyTabs.includes(tabId))
    ) {
      setActiveTab('dashboard');
      return;
    }
    setActiveTab(tabId);
    // Sync browser address bar with standalone namespace prefix
    const newPath = tabId === 'dashboard' ? '/EvaluasiPPPK' : `/EvaluasiPPPK/${tabId}`;
    try {
      window.history.pushState(null, '', newPath);
    } catch (e) {}
  };

  const handleReturnToPortal = () => {
    try {
      sessionStorage.setItem('portal_last_path', '/');
    } catch (e) {}
    window.location.href = '/';
  };

  const handleLogout = () => {
    clearPppkSessionToken();
    logout();
    try {
      window.history.pushState(null, '', '/EvaluasiPPPK/login');
    } catch (e) {}
  };

  // Password Change Modal (Self-Service & Mandatory First-Login Enforcement)
  const [isChangePasswordModalOpen, setIsChangePasswordModalOpen] = useState(false);
  const [cpCurrentPassword, setCpCurrentPassword] = useState('');
  const [cpNewPassword, setCpNewPassword] = useState('');
  const [cpConfirmPassword, setCpConfirmPassword] = useState('');
  const [cpShowPasswords, setCpShowPasswords] = useState(false);
  const [cpLoading, setCpLoading] = useState(false);
  const [cpError, setCpError] = useState('');

  // Verify live directory session when an in-memory Bearer token is present
  useEffect(() => {
    if (!isAuthenticated || !getPppkSessionToken()) return;
    let cancelled = false;
    fetchPppkSessionMe()
      .then((me) => {
        if (cancelled) return;
        const nextMustChange = Boolean(me.mustChangePassword);
        const nextOverride = me.user?.roleOverride;
        if (
          Boolean(user?.mustChangePassword) !== nextMustChange ||
          (nextOverride && user?.pppkRoleOverride !== nextOverride)
        ) {
          updateUser({
            mustChangePassword: nextMustChange,
            pppkRoleOverride: nextOverride ?? user?.pppkRoleOverride
          });
        }
      })
      .catch((err: any) => {
        if (cancelled) return;
        if (err?.status === 403) {
          clearPppkSessionToken();
          logout();
          showToast(err?.message || 'Akun Anda telah dinonaktifkan oleh Administrator.', 'error');
        }
      });
    return () => {
      cancelled = true;
    };
  }, [isAuthenticated]);

  const isMandatoryPasswordGateOpen = Boolean(isAuthenticated && user?.mustChangePassword);

  const openSelfServiceChangePassword = () => {
    setCpCurrentPassword('');
    setCpNewPassword('');
    setCpConfirmPassword('');
    setCpShowPasswords(false);
    setCpError('');
    setIsChangePasswordModalOpen(true);
  };

  const handleSubmitPasswordUpdate = async (e: React.FormEvent, isForcedGate: boolean) => {
    e.preventDefault();
    setCpError('');

    const cur = cpCurrentPassword.trim();
    const next = cpNewPassword.trim();
    const conf = cpConfirmPassword.trim();

    if (next.length < 6) {
      setCpError('Kata sandi baru minimal 6 karakter.');
      return;
    }
    if (next !== conf) {
      setCpError('Konfirmasi kata sandi baru tidak sama.');
      return;
    }

    const needsReauth = !getPppkSessionToken() || !isForcedGate;
    if (needsReauth && !cur) {
      setCpError('Silakan masukkan kata sandi saat ini terlebih dahulu.');
      return;
    }

    setCpLoading(true);
    try {
      if (!getPppkSessionToken() && user?.nip) {
        await loginEvaluasiPppk(user.nip, cur);
      }
      await changePppkPassword({
        currentPassword: isForcedGate ? undefined : cur,
        newPassword: next,
        confirmPassword: conf
      });
      updateUser({ mustChangePassword: false });
      setIsChangePasswordModalOpen(false);
      setCpCurrentPassword('');
      setCpNewPassword('');
      setCpConfirmPassword('');
      showToast('Kata sandi berhasil diperbarui.', 'success');
    } catch (err: any) {
      setCpError(err?.message || 'Gagal memperbarui kata sandi.');
    } finally {
      setCpLoading(false);
    }
  };

  const refreshAllData = useCallback(() => {
    setAssignments(getPenugasanPenilaiList());
    setEnterprisePeriods(getMasterPeriodePenilaian());
    setAllEmployees(getAllEmployees());
  }, []);

  // If user is not authenticated, show standalone Evaluasi PPPK Login
  if (!isAuthenticated) {
    return (
      <EvaluasiPPPKLoginPage
        onSuccessLogin={() => {
          try {
            window.history.replaceState(null, '', '/EvaluasiPPPK');
          } catch (e) {}
          refreshAllData();
          showToast('Berhasil masuk ke Sistem Evaluasi Kinerja PPPK DJKI.', 'success');
        }}
        onReturnToPortal={handleReturnToPortal}
      />
    );
  }

  // Active period entity
  const currentPeriod = enterprisePeriods.find(p => p.id === selectedPeriodId) || enterprisePeriods[0];

  // Count pending items safely
  const safeEvaluations = getPPPKEvaluations() || [];
  const pendingCorrections = Array.isArray(safeEvaluations)
    ? safeEvaluations.filter(e => e && e.status === 'CORRECTION_REQUESTED').length
    : 0;
  const pendingAssignments = Array.isArray(assignments)
    ? assignments.filter(a => a && a.status === 'MENUNGGU_VERIFIKASI').length
    : 0;

  // Auto-resolve appropriate persona when entering simulation or switching simRole
  const resolveDefaultPegawaiForRole = useCallback((targetRole: SimRole): Pegawai | null => {
    const periodList = assignments.filter(a => a && a.periodeId === selectedPeriodId);
    const pool = periodList.length > 0 ? periodList : assignments;

    if (targetRole === 'PEJABAT_PENILAI') {
      const sample = pool.find(a => a.pejabatPenilaiNip || a.pejabatPenilaiId);
      if (sample) {
        return allEmployees.find(e => isSameNip(e.nip, sample.pejabatPenilaiNip || sample.pejabatPenilaiId)) || {
          id: sample.pejabatPenilaiId,
          nip: sample.pejabatPenilaiNip || sample.pejabatPenilaiId,
          nama: sample.pejabatPenilaiNama,
          jabatan: sample.pejabatPenilaiJabatan,
          unitKerja: sample.pejabatPenilaiUnit || 'DJKI',
          jenisPegawai: 'PNS',
          status: 'Aktif'
        } as Pegawai;
      }
    } else if (targetRole === 'PNS_PENILAI' || targetRole === 'REKAN_PNS') {
      const sample = pool.find(a => a.rekanPnsNip || a.rekanPnsId);
      if (sample) {
        return allEmployees.find(e => isSameNip(e.nip, sample.rekanPnsNip || sample.rekanPnsId)) || {
          id: sample.rekanPnsId || '',
          nip: sample.rekanPnsNip || sample.rekanPnsId || '',
          nama: sample.rekanPnsNama || 'Rekan PNS',
          jabatan: sample.rekanPnsJabatan || 'PNS',
          unitKerja: sample.rekanPnsUnit || 'DJKI',
          jenisPegawai: 'PNS',
          status: 'Aktif'
        } as Pegawai;
      }
    } else if (targetRole === 'PPPK_PENILAI' || targetRole === 'REKAN_PPPK') {
      const sample = pool.find(a => a.rekanPppkNip || a.rekanPppkId);
      if (sample) {
        return allEmployees.find(e => isSameNip(e.nip, sample.rekanPppkNip || sample.rekanPppkId)) || {
          id: sample.rekanPppkId || '',
          nip: sample.rekanPppkNip || sample.rekanPppkId || '',
          nama: sample.rekanPppkNama || 'Rekan PPPK',
          jabatan: sample.rekanPppkJabatan || 'PPPK',
          unitKerja: sample.rekanPppkUnit || 'DJKI',
          jenisPegawai: 'PPPK',
          status: 'Aktif'
        } as Pegawai;
      }
    } else if (targetRole === 'PPPK_DINILAI' || targetRole === 'PPPK') {
      const sample = pool[0];
      if (sample) {
        return allEmployees.find(e => isSameNip(e.nip, sample.pppkNip || sample.pppkDinilaiId)) || realPegawai;
      }
    }
    return realPegawai;
  }, [assignments, allEmployees, selectedPeriodId, realPegawai]);

  const handleSimRoleChange = useCallback((nextRole: SimRole) => {
    setSimRole(nextRole);
    setSimPegawai(resolveDefaultPegawaiForRole(nextRole));
    setSelectedAssignmentId(undefined);
    handleSelectTab('dashboard');
  }, [resolveDefaultPegawaiForRole]);

  const handleToggleSimulation = useCallback(() => {
    setIsSimulationMode(prev => {
      const next = !prev;
      if (next) {
        const nextRole: SimRole = activeRole === 'PEJABAT_PENILAI' ? 'PEJABAT_PENILAI' : 'PEJABAT_PENILAI';
        setSimRole(nextRole);
        setSimPegawai(resolveDefaultPegawaiForRole(nextRole));
        handleSelectTab('dashboard');
      }
      return next;
    });
  }, [activeRole, resolveDefaultPegawaiForRole]);

  return (
    <EvaluasiPPPKLayout
      activeRole={activeRole}
      activePegawai={activePegawai}
      realRoles={realRoles}
      onSelectRole={(r) => {
        setSelectedRealRole(r);
        handleSelectTab('dashboard');
      }}
      activeTab={activeTab}
      onSelectTab={handleSelectTab}
      periods={enterprisePeriods}
      selectedPeriodId={selectedPeriodId}
      onChangePeriod={(pid) => setSelectedPeriodId(pid)}
      onLogout={handleLogout}
      onReturnToPortal={handleReturnToPortal}
      canReturnToPortal={isPortalAdminOrEditor}
      pendingCorrectionCount={pendingCorrections}
      pendingAssignmentCount={pendingAssignments}
      isSimulationActive={isSimulationActive}
      onToggleSimulation={isAdministratorOrEditor ? handleToggleSimulation : undefined}
      onOpenChangePassword={openSelfServiceChangePassword}
    >
      {/* Role & Persona Preview Bar (Admin/Editor only) */}
      {isSimulationActive && (
        <RoleAndPeriodSelectorBar
          activeRole={simRole}
          onChangeRole={handleSimRoleChange}
          selectedPeriodId={selectedPeriodId}
          onChangePeriod={(pid) => setSelectedPeriodId(pid)}
          periods={enterprisePeriods}
          activePegawai={simPegawai}
          onChangePegawai={(p) => setSimPegawai(p)}
          allEmployees={allEmployees}
        />
      )}
      {/* Toast Alert */}
      {toast && (
        <div className="fixed bottom-6 right-6 z-50 flex items-center gap-3 px-5 py-3 rounded-2xl shadow-xl bg-slate-900 text-white border border-slate-700 animate-fade-in text-xs font-bold">
          {toast.type === 'success' && <i className="bi bi-check-circle-fill text-emerald-400 text-base"></i>}
          {toast.type === 'error' && <i className="bi bi-exclamation-triangle-fill text-rose-400 text-base"></i>}
          {toast.type === 'info' && <i className="bi bi-info-circle-fill text-blue-400 text-base"></i>}
          <span>{toast.message}</span>
        </div>
      )}

      {/* Warning if account is not linked to official master pegawai */}
      {isUnlinkedPegawai && (
        <div className="bg-amber-500/10 border border-amber-500/30 rounded-2xl p-4 text-amber-900 flex items-start gap-3 text-xs">
          <i className="bi bi-shield-exclamation text-amber-600 text-lg shrink-0 mt-0.5"></i>
          <div>
            <div className="font-black text-amber-950 uppercase tracking-wide">Pemberitahuan Status Akun</div>
            <p className="mt-0.5 text-amber-800">
              Akun Anda telah terotentikasi, namun data NIP ({user?.nip || '-'}) belum terhubung dengan master pegawai resmi DJKI. Fitur penilaian operasional dinonaktifkan hingga data penugasan Anda dipetakan oleh Administrator SDM.
            </p>
          </div>
        </div>
      )}

      {/* Render Active Tab Content */}
      {activeTab === 'dashboard' && (
        <PPPKEnterpriseDashboardTab
          activeRole={activeRole}
          activePegawai={activePegawai}
          selectedPeriod={currentPeriod}
          selectedPeriodId={selectedPeriodId}
          assignments={assignments}
          allEmployees={allEmployees}
          onNavigateTab={(tabKey, assignmentId) => {
            if (assignmentId) setSelectedAssignmentId(assignmentId);
            handleSelectTab(tabKey);
          }}
          onRefreshData={refreshAllData}
          onRefreshAll={refreshAllData}
        />
      )}

      {activeTab === 'penetapan-penilai' && (
        <PPPKPenetapanPenilaiTab
          activeRole={activeRole}
          activePegawai={activePegawai}
          selectedPeriod={currentPeriod}
          selectedPeriodId={selectedPeriodId}
          assignments={assignments}
          allPegawai={allEmployees}
          allEmployees={allEmployees}
          selectedAssignmentId={selectedAssignmentId}
          onRefreshData={refreshAllData}
          onRefreshAll={refreshAllData}
          onNavigateToNext={(id) => {
            if (id) setSelectedAssignmentId(id);
            handleSelectTab('penilaian-hasil-kerja');
          }}
          showToast={showToast}
        />
      )}

      {activeTab === 'penilaian-hasil-kerja' && (
        <PPPKPenilaianHasilKerjaTab
          activeRole={activeRole}
          activePegawai={activePegawai}
          selectedPeriod={currentPeriod}
          selectedPeriodId={selectedPeriodId}
          assignments={assignments}
          selectedAssignmentId={selectedAssignmentId}
          preselectedAssignmentId={selectedAssignmentId}
          onNavigateNext={(id) => {
            if (id) setSelectedAssignmentId(id);
            handleSelectTab('penilaian-perilaku');
          }}
          onRefreshData={refreshAllData}
          onRefreshAll={refreshAllData}
          showToast={showToast}
        />
      )}

      {activeTab === 'penilaian-perilaku' && (
        <PPPKPenilaianPerilakuTab
          activeRole={activeRole}
          activePegawai={activePegawai}
          selectedPeriod={currentPeriod}
          selectedPeriodId={selectedPeriodId}
          assignments={assignments}
          selectedAssignmentId={selectedAssignmentId}
          preselectedAssignmentId={selectedAssignmentId}
          onNavigateNext={(id) => {
            if (id) setSelectedAssignmentId(id);
            handleSelectTab('penilaian-kehadiran');
          }}
          onRefreshData={refreshAllData}
          onRefreshAll={refreshAllData}
          showToast={showToast}
        />
      )}

      {activeTab === 'penilaian-kehadiran' && (
        <PPPKPenilaianKehadiranTab
          activeRole={activeRole}
          activePegawai={activePegawai}
          selectedPeriod={currentPeriod}
          selectedPeriodId={selectedPeriodId}
          assignments={assignments}
          onNavigateTab={(tabKey?: string, id?: string) => {
            if (id) setSelectedAssignmentId(id);
            handleSelectTab((tabKey as any) || 'hasil-penilaian');
          }}
          onRefreshData={refreshAllData}
          onRefreshAll={refreshAllData}
          showToast={showToast}
        />
      )}

      {activeTab === 'hasil-penilaian' && !isPppkDinilaiRole && (
        <PPPKHasilPenilaianTab
          activeRole={activeRole}
          activePegawai={activePegawai}
          selectedPeriod={currentPeriod}
          selectedPeriodId={selectedPeriodId}
          assignments={assignments}
          selectedAssignmentId={selectedAssignmentId}
          preselectedAssignmentId={selectedAssignmentId}
          onNavigateToFinalisasi={(id?: string) => {
            if (id) setSelectedAssignmentId(id);
            handleSelectTab('finalisasi');
          }}
          onNavigateTab={(tabKey?: string, id?: string) => {
            if (id) setSelectedAssignmentId(id);
            handleSelectTab((tabKey as any) || 'finalisasi');
          }}
          onRefreshData={refreshAllData}
          onRefreshAll={refreshAllData}
          showToast={showToast}
        />
      )}

      {activeTab === 'finalisasi' && !isPppkDinilaiRole && (
        <PPPKFinalisasiTab
          activeRole={activeRole}
          activePegawai={activePegawai}
          selectedPeriod={currentPeriod}
          selectedPeriodId={selectedPeriodId}
          assignments={assignments}
          selectedAssignmentId={selectedAssignmentId}
          onRefreshData={refreshAllData}
          onRefreshAll={refreshAllData}
          showToast={showToast}
        />
      )}

      {activeTab === 'koreksi' && (
        <EvaluasiPPPKCorrectionTab
          activeRole={activeRole}
          activePegawai={activePegawai}
          selectedPeriod={currentPeriod}
          selectedPeriodId={selectedPeriodId}
          onRefreshData={refreshAllData}
          showToast={showToast}
        />
      )}

      {activeTab === 'riwayat-penilaian' && (
        <PPPKRiwayatPenilaianTab
          activeRole={activeRole}
          activePegawai={activePegawai}
          periods={enterprisePeriods}
          assignments={assignments}
          onSelectPeriod={(pid: string) => setSelectedPeriodId(pid)}
          onNavigateTab={(tabKey?: string, id?: string) => {
            if (id) setSelectedAssignmentId(id);
            if (tabKey) handleSelectTab(tabKey as any);
          }}
        />
      )}

      {activeTab === 'laporan' && (
        <PPPKLaporanTab
          activeRole={activeRole}
          activePegawai={activePegawai}
          selectedPeriod={currentPeriod}
          selectedPeriodId={selectedPeriodId}
          assignments={assignments}
          selectedAssignmentId={selectedAssignmentId}
          preselectedAssignmentId={selectedAssignmentId}
          onRefreshData={refreshAllData}
          onRefreshAll={refreshAllData}
          showToast={showToast}
        />
      )}

      {activeTab === 'manajemen-user' && activeRole === 'ADMIN' && (
        <PPPKManajemenUserTab
          activeRole={activeRole}
          activePegawai={activePegawai}
          allEmployees={allEmployees}
          currentUserNip={user?.nip}
          showToast={showToast}
        />
      )}

      {activeTab === 'pengaturan-periode' && (
        <PPPKPengaturanPeriodeTab
          activeRole={activeRole}
          activePegawai={activePegawai}
          periods={enterprisePeriods}
          onRefreshData={refreshAllData}
          onRefreshAll={refreshAllData}
          showToast={showToast}
        />
      )}

      {activeTab === 'audit-log' && (
        <EvaluasiPPPKAuditTab />
      )}

      {/* Mandatory First-Login Password Change Overlay */}
      {isMandatoryPasswordGateOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl shadow-2xl w-full max-w-md p-6 space-y-4">
            <div className="space-y-1">
              <div className="text-xs font-semibold text-amber-700">Keamanan Akun · Wajib Diperbarui</div>
              <h3 className="text-base font-bold text-slate-900">Buat Kata Sandi Pribadi Baru</h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                Akun <span className="font-semibold text-slate-900">{user?.name}</span> ({user?.nip}) masih menggunakan kata sandi default atau baru direset. Silakan tetapkan kata sandi pribadi minimal 6 karakter sebelum mengakses evaluasi.
              </p>
            </div>

            {cpError && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium">
                {cpError}
              </div>
            )}

            <form onSubmit={(e) => handleSubmitPasswordUpdate(e, true)} className="space-y-3.5">
              {!getPppkSessionToken() && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Kata Sandi Saat Ini / Default
                  </label>
                  <input
                    type={cpShowPasswords ? 'text' : 'password'}
                    value={cpCurrentPassword}
                    onChange={(e) => setCpCurrentPassword(e.target.value)}
                    placeholder="Masukkan kata sandi default Anda"
                    autoComplete="current-password"
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    required
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Kata Sandi Baru
                </label>
                <input
                  type={cpShowPasswords ? 'text' : 'password'}
                  value={cpNewPassword}
                  onChange={(e) => setCpNewPassword(e.target.value)}
                  placeholder="Minimal 6 karakter (bukan sandi default)"
                  autoComplete="new-password"
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Konfirmasi Kata Sandi Baru
                </label>
                <input
                  type={cpShowPasswords ? 'text' : 'password'}
                  value={cpConfirmPassword}
                  onChange={(e) => setCpConfirmPassword(e.target.value)}
                  placeholder="Ulangi kata sandi baru"
                  autoComplete="new-password"
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  required
                />
              </div>

              <label className="flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
                <input
                  type="checkbox"
                  checked={cpShowPasswords}
                  onChange={(e) => setCpShowPasswords(e.target.checked)}
                  className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                />
                <span>Tampilkan kata sandi</span>
              </label>

              <div className="pt-2 flex items-center justify-between gap-2.5 border-t border-slate-200">
                <button
                  type="button"
                  onClick={handleLogout}
                  disabled={cpLoading}
                  className="px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
                >
                  Keluar
                </button>
                <button
                  type="submit"
                  disabled={cpLoading}
                  className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  {cpLoading ? 'Menyimpan...' : 'Simpan Kata Sandi Baru'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Self-Service Ubah Kata Sandi Modal */}
      {isChangePasswordModalOpen && !isMandatoryPasswordGateOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl shadow-2xl w-full max-w-md overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900">Ubah Kata Sandi</h3>
                <p className="text-xs text-slate-500 font-mono tabular-nums mt-0.5">
                  NIP: {user?.nip || '-'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsChangePasswordModalOpen(false)}
                aria-label="Tutup dialog ubah kata sandi"
                className="p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <i className="bi bi-x-lg"></i>
              </button>
            </div>

            <form onSubmit={(e) => handleSubmitPasswordUpdate(e, false)} className="p-6 space-y-4">
              {cpError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium">
                  {cpError}
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Kata Sandi Saat Ini
                </label>
                <input
                  type={cpShowPasswords ? 'text' : 'password'}
                  value={cpCurrentPassword}
                  onChange={(e) => setCpCurrentPassword(e.target.value)}
                  placeholder="Masukkan kata sandi lama"
                  autoComplete="current-password"
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Kata Sandi Baru
                </label>
                <input
                  type={cpShowPasswords ? 'text' : 'password'}
                  value={cpNewPassword}
                  onChange={(e) => setCpNewPassword(e.target.value)}
                  placeholder="Minimal 6 karakter"
                  autoComplete="new-password"
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Konfirmasi Kata Sandi Baru
                </label>
                <input
                  type={cpShowPasswords ? 'text' : 'password'}
                  value={cpConfirmPassword}
                  onChange={(e) => setCpConfirmPassword(e.target.value)}
                  placeholder="Ulangi kata sandi baru"
                  autoComplete="new-password"
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  required
                />
              </div>

              <label className="flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
                <input
                  type="checkbox"
                  checked={cpShowPasswords}
                  onChange={(e) => setCpShowPasswords(e.target.checked)}
                  className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                />
                <span>Tampilkan kata sandi</span>
              </label>

              <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setIsChangePasswordModalOpen(false)}
                  disabled={cpLoading}
                  className="px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={cpLoading}
                  className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  {cpLoading ? 'Menyimpan...' : 'Simpan Kata Sandi'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

    </EvaluasiPPPKLayout>
  );
};

export default EvaluasiPPPKApp;
