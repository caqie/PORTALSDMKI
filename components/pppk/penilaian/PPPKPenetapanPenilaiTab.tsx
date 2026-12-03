import React, { useState, useMemo } from 'react';
import {
  PPPKPenugasanPenilai,
  Pegawai,
  EvaluationPeriod,
  PPPKJenisPejabatPenilai
} from '../../../types';
import { SimRole } from './RoleAndPeriodSelectorBar';
import {
  usulkanPejabatPenilai,
  verifikasiUsulanPejabatPenilai,
  tetapkanRekanKerjaGanda,
  getPenugasanPenilaiList,
  getMasterPeriods,
  savePenugasanPenilai,
  updatePenugasanPenilai,
  deletePenugasanPenilai,
  resetRekanKerja,
  isSameNip,
  matchesNameOrNipQuery,
  isPejabatSubordinateAssignment,
  isSameUnitKerja,
  isGenericRootUnit,
  isPegawaiInSameUnitKerja
} from '../../../services/pppkPenilaianModuleService';
import { getAllEmployees } from '../../../services/pppkEvaluationService';
import { SearchablePegawaiSelect, SearchableAssignmentSelect } from './SearchablePegawaiSelect';

interface PPPKPenetapanPenilaiTabProps {
  activeRole: SimRole;
  activePegawai: Pegawai | null;
  selectedPeriod?: EvaluationPeriod | undefined;
  selectedPeriodId?: string;
  assignments?: PPPKPenugasanPenilai[];
  allPegawai?: Pegawai[];
  allEmployees?: Pegawai[];
  selectedAssignmentId?: string;
  onRefreshData?: () => void;
  onRefreshAll?: () => void;
  onNavigateToNext?: (penugasanId?: string) => void;
  showToast?: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

export const PPPKPenetapanPenilaiTab: React.FC<PPPKPenetapanPenilaiTabProps> = ({
  activeRole,
  activePegawai,
  selectedPeriod,
  selectedPeriodId,
  assignments,
  allPegawai,
  allEmployees,
  selectedAssignmentId,
  onRefreshData,
  onRefreshAll,
  onNavigateToNext,
  showToast
}) => {
  const safeShowToast = (msg: string, type?: 'success' | 'error' | 'info') => {
    if (showToast) showToast(msg, type);
  };

  const safeRefresh = () => {
    if (onRefreshData) onRefreshData();
    if (onRefreshAll) onRefreshAll();
  };

  const effectiveAllPegawai = useMemo(() => {
    if (allPegawai && Array.isArray(allPegawai) && allPegawai.length > 0) return allPegawai;
    if (allEmployees && Array.isArray(allEmployees) && allEmployees.length > 0) return allEmployees;
    return getAllEmployees() || [];
  }, [allPegawai, allEmployees]);

  const effectiveAssignments = useMemo(() => {
    if (assignments && Array.isArray(assignments) && assignments.length > 0) return assignments;
    return getPenugasanPenilaiList() || [];
  }, [assignments]);

  const effectivePeriod = useMemo(() => {
    if (selectedPeriod) return selectedPeriod;
    const periods = getMasterPeriods();
    if (selectedPeriodId) {
      return periods.find(p => p.id === selectedPeriodId) || periods[0];
    }
    return periods[0];
  }, [selectedPeriod, selectedPeriodId]);

  // Filtered assignments for period (strictly per period to prevent cross-period leakage)
  const periodAssignments = useMemo(() => {
    const list = effectiveAssignments || [];
    if (!effectivePeriod) return list;
    return list.filter(a => a && a.periodeId === effectivePeriod.id);
  }, [effectiveAssignments, effectivePeriod]);

  // Target assignment selection for Pejabat Penilai or Admin
  const [activeAssignId, setActiveAssignId] = useState<string>(
    selectedAssignmentId || (periodAssignments[0]?.id ?? '')
  );

  // Table filter & search states
  const [tableSearchQuery, setTableSearchQuery] = useState<string>('');
  const [tableUnitFilter, setTableUnitFilter] = useState<string>('ALL');
  const [onlyMyUnitProposal, setOnlyMyUnitProposal] = useState<boolean>(false);
  const [onlyUnitAddPppk, setOnlyUnitAddPppk] = useState<boolean>(true);

  const isPppkRole = activeRole === 'PPPK_DINILAI' || activeRole === 'PPPK';

  // Role-scoped assignments (PEJABAT_PENILAI sees ONLY their subordinates / unit scope)
  const roleScopedAssignments = useMemo(() => {
    const list = periodAssignments || [];
    if (activeRole === 'ADMIN') return list;
    if (!activePegawai) return [];
    if (activeRole === 'PEJABAT_PENILAI') {
      return list.filter(a => isPejabatSubordinateAssignment(a, activePegawai, effectiveAllPegawai));
    }
    if (isPppkRole) {
      return list.filter(a => a && (isSameNip(a.pppkDinilaiId, activePegawai.nip) || isSameNip(a.pppkNip, activePegawai.nip)));
    }
    return [];
  }, [periodAssignments, activeRole, activePegawai, effectiveAllPegawai, isPppkRole]);

  // Distinct units for Admin filter
  const unitOptions = useMemo(() => {
    const set = new Set<string>();
    (periodAssignments || []).forEach(a => {
      if (a?.pppkUnitKerja) set.add(a.pppkUnitKerja);
    });
    (effectiveAllPegawai || []).forEach(e => {
      if (e?.unitKerja && !isGenericRootUnit(e.unitKerja)) set.add(e.unitKerja);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [periodAssignments, effectiveAllPegawai]);

  // Filtered table assignments (by Unit Kerja for Admin + Name/NIP search for Admin & Pejabat Penilai)
  const filteredTableAssignments = useMemo(() => {
    return (roleScopedAssignments || []).filter(a => {
      if (!a) return false;
      const matchUnit =
        activeRole !== 'ADMIN' ||
        tableUnitFilter === 'ALL' ||
        isSameUnitKerja(a.pppkUnitKerja, tableUnitFilter) ||
        a.pppkUnitKerja === tableUnitFilter;
      const matchSearch = matchesNameOrNipQuery(tableSearchQuery, a.pppkNama, a.pppkNip, [
        a.pejabatPenilaiNama,
        a.pejabatPenilaiNip,
        a.rekanPnsNama,
        a.rekanPppkNama,
        a.pppkUnitKerja,
        a.pppkJabatan
      ]);
      return matchUnit && matchSearch;
    });
  }, [roleScopedAssignments, activeRole, tableUnitFilter, tableSearchQuery]);

  // Active targeted assignment (NEVER fall back to another employee for PPPK_DINILAI / PPPK or outside Pejabat scope)
  const activeAssignment = useMemo(() => {
    const list = roleScopedAssignments || [];
    if (isPppkRole) {
      return list[0];
    }
    if (selectedAssignmentId && list.some(a => a && a.id === selectedAssignmentId)) {
      return list.find(a => a && a.id === activeAssignId) || list.find(a => a && a.id === selectedAssignmentId) || list[0];
    }
    return list.find(a => a && a.id === activeAssignId) || list[0];
  }, [roleScopedAssignments, activeAssignId, isPppkRole, selectedAssignmentId]);

  React.useEffect(() => {
    if (selectedAssignmentId && roleScopedAssignments.some(a => a.id === selectedAssignmentId)) {
      setActiveAssignId(selectedAssignmentId);
    } else if (!roleScopedAssignments.some(a => a.id === activeAssignId)) {
      setActiveAssignId(roleScopedAssignments[0]?.id || '');
    }
  }, [selectedAssignmentId, roleScopedAssignments, activeRole, activePegawai?.nip]);

  // PPPK Form State for Usulkan Pejabat Penilai & Atasan
  const [jenisPejabat, setJenisPejabat] = useState<PPPKJenisPejabatPenilai>('KETUA_TIM_KERJA');
  const [selectedPejabatNip, setSelectedPejabatNip] = useState<string>('');
  const [selectedPppkAtasanNip, setSelectedPppkAtasanNip] = useState<string>('');

  React.useEffect(() => {
    if (activeAssignment) {
      setJenisPejabat(activeAssignment.jenisPejabatPenilai || 'KETUA_TIM_KERJA');
      setSelectedPejabatNip(activeAssignment.pejabatPenilaiNip || activeAssignment.pejabatPenilaiId || '');
      setSelectedPppkAtasanNip(activeAssignment.atasanPejabatPenilaiNip || activeAssignment.atasanPejabatPenilaiId || '');
    } else {
      setJenisPejabat('KETUA_TIM_KERJA');
      setSelectedPejabatNip('');
      setSelectedPppkAtasanNip('');
    }
  }, [activeAssignment?.id, effectivePeriod?.id, activePegawai?.nip]);

  // Admin Verification Modal/State
  const [rejectReason, setRejectReason] = useState<string>('');
  const [verifModalOpen, setVerifModalOpen] = useState<boolean>(false);
  const [verifTarget, setVerifTarget] = useState<PPPKPenugasanPenilai | null>(null);

  // Add Assignment Modal/State (for Admin & Pejabat Penilai)
  const [addModalOpen, setAddModalOpen] = useState<boolean>(false);
  const [addPppkNip, setAddPppkNip] = useState<string>('');
  const [addJenisPejabat, setAddJenisPejabat] = useState<PPPKJenisPejabatPenilai>('KETUA_TIM_KERJA');
  const [addPejabatNip, setAddPejabatNip] = useState<string>('');
  const [addPnsNip, setAddPnsNip] = useState<string>('');
  const [addPppkPeerNip, setAddPppkPeerNip] = useState<string>('');
  const [addAtasanNip, setAddAtasanNip] = useState<string>('');
  const [addInitialStatus, setAddInitialStatus] = useState<PPPKPenugasanPenilai['status']>('DISETUJUI');

  // Edit Assignment Modal/State (for Admin & Pejabat Penilai)
  const [editModalOpen, setEditModalOpen] = useState<boolean>(false);
  const [editTarget, setEditTarget] = useState<PPPKPenugasanPenilai | null>(null);
  const [editJenisPejabat, setEditJenisPejabat] = useState<PPPKJenisPejabatPenilai>('KETUA_TIM_KERJA');
  const [editPejabatNip, setEditPejabatNip] = useState<string>('');
  const [editPnsNip, setEditPnsNip] = useState<string>('');
  const [editPppkNip, setEditPppkNip] = useState<string>('');
  const [editAtasanNip, setEditAtasanNip] = useState<string>('');
  const [editStatus, setEditStatus] = useState<PPPKPenugasanPenilai['status']>('DISETUJUI');

  // Delete / Reset Confirmation Modal/State
  const [deleteModalOpen, setDeleteModalOpen] = useState<boolean>(false);
  const [deleteTarget, setDeleteTarget] = useState<PPPKPenugasanPenilai | null>(null);
  const [deleteActionType, setDeleteActionType] = useState<'DELETE_ASSIGNMENT' | 'RESET_PEERS'>('DELETE_ASSIGNMENT');

  // Pejabat Penilai Penetapan Rekan State
  const [selectedPnsNip, setSelectedPnsNip] = useState<string>('');
  const [selectedPppkNip, setSelectedPppkNip] = useState<string>('');
  const [selectedAtasanNip, setSelectedAtasanNip] = useState<string>('');

  // Categorized employee lists
  const pnsList = useMemo(() => {
    return (effectiveAllPegawai || []).filter(p => !(p.jenisPegawai || p.status || '').toUpperCase().includes('PPPK'));
  }, [effectiveAllPegawai]);

  const pppkList = useMemo(() => {
    return (effectiveAllPegawai || []).filter(p => (p.jenisPegawai || p.status || '').toUpperCase().includes('PPPK'));
  }, [effectiveAllPegawai]);

  // Handle PPPK Submitting Proposal
  const handleUsulkan = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activePegawai || !effectivePeriod) return;

    if (!selectedPejabatNip) {
      safeShowToast('Pilih nama Pejabat Penilai / Atasan Langsung terlebih dahulu.', 'error');
      return;
    }

    const pejabatPegawai = effectiveAllPegawai.find(p => isSameNip(p.nip, selectedPejabatNip));
    if (!pejabatPegawai) {
      safeShowToast('Data Pejabat Penilai tidak ditemukan.', 'error');
      return;
    }

    const atasanPegawai = selectedPppkAtasanNip
      ? effectiveAllPegawai.find(p => isSameNip(p.nip, selectedPppkAtasanNip))
      : undefined;

    try {
      usulkanPejabatPenilai(
        effectivePeriod.id,
        effectivePeriod.year,
        effectivePeriod.semester,
        activePegawai,
        jenisPejabat,
        pejabatPegawai,
        activePegawai.nip,
        activePegawai.nama,
        atasanPegawai
      );
      safeRefresh();
      safeShowToast('Usulan Pejabat Penilai & Atasan Langsung berhasil dikirim ke Admin SDM untuk diverifikasi.', 'success');
    } catch (err: any) {
      safeShowToast(err.message || 'Gagal mengajukan usulan pejabat penilai.', 'error');
    }
  };

  // Handle Admin Approval / Rejection
  const handleAdminApprove = (target: PPPKPenugasanPenilai) => {
    try {
      verifikasiUsulanPejabatPenilai(
        target.id,
        true,
        'Disetujui oleh Admin SDM sesuai struktur organisasi dan SK penugasan.',
        activePegawai?.nip || 'admin',
        activePegawai?.nama || 'Admin SDM'
      );
      safeRefresh();
      safeShowToast(`Usulan Pejabat Penilai untuk ${target.pppkNama} berhasil disetujui.`, 'success');
    } catch (err: any) {
      safeShowToast(err.message, 'error');
    }
  };

  const handleAdminReject = () => {
    if (!verifTarget) return;
    if (!rejectReason || rejectReason.trim().length < 5) {
      safeShowToast('Wajib memberikan alasan penolakan minimal 5 karakter.', 'error');
      return;
    }

    try {
      verifikasiUsulanPejabatPenilai(
        verifTarget.id,
        false,
        rejectReason,
        activePegawai?.nip || 'admin',
        activePegawai?.nama || 'Admin SDM'
      );
      setVerifModalOpen(false);
      setRejectReason('');
      setVerifTarget(null);
      safeRefresh();
      safeShowToast('Usulan berhasil ditolak dan status dikembalikan ke PPPK.', 'info');
    } catch (err: any) {
      safeShowToast(err.message, 'error');
    }
  };

  // Handle Pejabat Penilai Submitting Peers
  const handleSimpanRekan = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeAssignment) return;

    if (!selectedPnsNip) {
      safeShowToast('Pilih Rekan Kerja PNS (Bobot 20%) terlebih dahulu.', 'error');
      return;
    }
    if (!selectedPppkNip) {
      safeShowToast('Pilih Rekan Kerja PPPK (Bobot 20%) terlebih dahulu.', 'error');
      return;
    }

    const rekanPns = effectiveAllPegawai.find(p => p.nip === selectedPnsNip);
    const rekanPppk = effectiveAllPegawai.find(p => p.nip === selectedPppkNip);
    const atasanPejabat = effectiveAllPegawai.find(p => p.nip === selectedAtasanNip);

    if (!rekanPns || !rekanPppk) {
      safeShowToast('Data rekan kerja tidak valid.', 'error');
      return;
    }

    try {
      tetapkanRekanKerjaGanda(
        activeAssignment.id,
        rekanPns,
        rekanPppk,
        atasanPejabat,
        activePegawai?.nip || 'pejabat',
        activePegawai?.nama || 'Pejabat Penilai'
      );
      safeRefresh();
      safeShowToast('Penetapan 1 Rekan PNS + 1 Rekan PPPK berhasil! Tugas penilaian otomatis dibuat.', 'success');
      if (onNavigateToNext) {
        onNavigateToNext(activeAssignment.id);
      }
    } catch (err: any) {
      safeShowToast(err.message, 'error');
    }
  };

  // Handle Save New Assignment (Admin / Pejabat Penilai)
  const handleSaveAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!effectivePeriod) {
      safeShowToast('Periode evaluasi tidak aktif.', 'error');
      return;
    }

    if (!addPppkNip) {
      safeShowToast('Silakan pilih Pegawai PPPK yang akan dinilai.', 'error');
      return;
    }

    if (!addPejabatNip) {
      safeShowToast('Silakan pilih Pejabat Penilai Kinerja.', 'error');
      return;
    }

    const targetPppk = effectiveAllPegawai.find(p => p.nip === addPppkNip);
    const targetPejabat = effectiveAllPegawai.find(p => p.nip === addPejabatNip);
    const targetPns = addPnsNip ? effectiveAllPegawai.find(p => p.nip === addPnsNip) : undefined;
    const targetPppkPeer = addPppkPeerNip ? effectiveAllPegawai.find(p => p.nip === addPppkPeerNip) : undefined;
    const targetAtasan = addAtasanNip ? effectiveAllPegawai.find(p => p.nip === addAtasanNip) : undefined;

    if (!targetPppk || !targetPejabat) {
      safeShowToast('Data pegawai atau pejabat penilai tidak valid.', 'error');
      return;
    }

    try {
      const assignmentId = `ASSIGN-${effectivePeriod.year}-${effectivePeriod.semester}-${targetPppk.nip}`;
      const now = new Date().toLocaleString('id-ID');

      let finalStatus = addInitialStatus;
      if (targetPns && targetPppkPeer) {
        finalStatus = 'DALAM_PENILAIAN';
      }

      const newAssignment: PPPKPenugasanPenilai = {
        id: assignmentId,
        periodeId: effectivePeriod.id,
        year: effectivePeriod.year,
        semester: effectivePeriod.semester,
        pppkDinilaiId: targetPppk.nip,
        pppkNama: targetPppk.nama,
        pppkNip: targetPppk.nip,
        pppkJabatan: targetPppk.jabatan,
        pppkUnitKerja: targetPppk.unitKerja,
        pppkPangkat: targetPppk.pangkat || 'Golongan IX / Ahli Pertama',
        jenisPejabatPenilai: addJenisPejabat,
        pejabatPenilaiId: targetPejabat.nip,
        pejabatPenilaiNama: targetPejabat.nama,
        pejabatPenilaiNip: targetPejabat.nip,
        pejabatPenilaiJabatan: targetPejabat.jabatan,
        pejabatPenilaiUnit: targetPejabat.unitKerja,
        pejabatPenilaiPangkat: targetPejabat.pangkat || 'Pembina (IV/a)',
        rekanPnsId: targetPns?.nip,
        rekanPnsNama: targetPns?.nama,
        rekanPnsNip: targetPns?.nip,
        rekanPnsJabatan: targetPns?.jabatan,
        rekanPnsUnit: targetPns?.unitKerja,
        rekanPppkId: targetPppkPeer?.nip,
        rekanPppkNama: targetPppkPeer?.nama,
        rekanPppkNip: targetPppkPeer?.nip,
        rekanPppkJabatan: targetPppkPeer?.jabatan,
        rekanPppkUnit: targetPppkPeer?.unitKerja,
        atasanPejabatPenilaiId: targetAtasan?.nip,
        atasanPejabatPenilaiNama: targetAtasan?.nama,
        atasanPejabatPenilaiNip: targetAtasan?.nip,
        atasanPejabatPenilaiJabatan: targetAtasan?.jabatan,
        atasanPejabatPenilaiPangkat: targetAtasan?.pangkat,
        atasanPejabatPenilaiUnit: targetAtasan?.unitKerja,
        status: finalStatus,
        createdAt: now,
        createdBy: activePegawai?.nama || 'Admin SDM',
        updatedAt: now,
        updatedBy: activePegawai?.nama || 'Admin SDM'
      };

      savePenugasanPenilai(
        newAssignment,
        activePegawai?.nip || 'admin',
        activePegawai?.nama || 'Admin SDM'
      );

      // If peers provided, trigger peer assignment linking
      if (targetPns && targetPppkPeer) {
        try {
          tetapkanRekanKerjaGanda(
            assignmentId,
            targetPns,
            targetPppkPeer,
            targetAtasan,
            activePegawai?.nip || 'admin',
            activePegawai?.nama || 'Admin SDM'
          );
        } catch (linkErr) {
          console.warn('Auto link peers warning:', linkErr);
        }
      }

      setAddModalOpen(false);
      safeRefresh();
      safeShowToast(`Penugasan penilai untuk ${targetPppk.nama} berhasil dibuat.`, 'success');
    } catch (err: any) {
      safeShowToast(err.message || 'Gagal membuat penugasan baru.', 'error');
    }
  };

  // Open Edit Modal (Admin & Pejabat Penilai)
  const handleOpenEdit = (a: PPPKPenugasanPenilai) => {
    setEditTarget(a);
    setEditJenisPejabat(a.jenisPejabatPenilai || 'KETUA_TIM_KERJA');
    setEditPejabatNip(a.pejabatPenilaiId || '');
    setEditPnsNip(a.rekanPnsId || '');
    setEditPppkNip(a.rekanPppkId || '');
    setEditAtasanNip(a.atasanPejabatPenilaiId || '');
    setEditStatus(a.status);
    setEditModalOpen(true);
  };

  // Save Edit Assignment
  const handleSaveEdit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTarget) return;

    try {
      const updates: Partial<PPPKPenugasanPenilai> = {};

      if (activeRole === 'ADMIN') {
        if (editPejabatNip) {
          const pej = effectiveAllPegawai.find(p => p.nip === editPejabatNip);
          if (pej) {
            updates.pejabatPenilaiId = pej.nip;
            updates.pejabatPenilaiNama = pej.nama;
            updates.pejabatPenilaiNip = pej.nip;
            updates.pejabatPenilaiJabatan = pej.jabatan;
            updates.pejabatPenilaiUnit = pej.unitKerja;
            updates.pejabatPenilaiPangkat = pej.pangkat || 'Pembina (IV/a)';
            updates.jenisPejabatPenilai = editJenisPejabat;
          }
        }
        updates.status = editStatus;
      }

      // Rekan PNS
      if (editPnsNip) {
        const pns = effectiveAllPegawai.find(p => p.nip === editPnsNip);
        if (pns) {
          updates.rekanPnsId = pns.nip;
          updates.rekanPnsNama = pns.nama;
          updates.rekanPnsNip = pns.nip;
          updates.rekanPnsJabatan = pns.jabatan;
          updates.rekanPnsUnit = pns.unitKerja;
        }
      } else if (activeRole === 'ADMIN') {
        updates.rekanPnsId = undefined;
        updates.rekanPnsNama = undefined;
        updates.rekanPnsNip = undefined;
        updates.rekanPnsJabatan = undefined;
        updates.rekanPnsUnit = undefined;
      }

      // Rekan PPPK
      if (editPppkNip) {
        const pppk = effectiveAllPegawai.find(p => p.nip === editPppkNip);
        if (pppk) {
          updates.rekanPppkId = pppk.nip;
          updates.rekanPppkNama = pppk.nama;
          updates.rekanPppkNip = pppk.nip;
          updates.rekanPppkJabatan = pppk.jabatan;
          updates.rekanPppkUnit = pppk.unitKerja;
        }
      } else if (activeRole === 'ADMIN') {
        updates.rekanPppkId = undefined;
        updates.rekanPppkNama = undefined;
        updates.rekanPppkNip = undefined;
        updates.rekanPppkJabatan = undefined;
        updates.rekanPppkUnit = undefined;
      }

      // Atasan Pejabat
      if (editAtasanNip) {
        const atasan = effectiveAllPegawai.find(p => p.nip === editAtasanNip);
        if (atasan) {
          updates.atasanPejabatPenilaiId = atasan.nip;
          updates.atasanPejabatPenilaiNama = atasan.nama;
          updates.atasanPejabatPenilaiNip = atasan.nip;
          updates.atasanPejabatPenilaiJabatan = atasan.jabatan;
          updates.atasanPejabatPenilaiPangkat = atasan.pangkat;
          updates.atasanPejabatPenilaiUnit = atasan.unitKerja;
        }
      }

      // Auto update status to DALAM_PENILAIAN if both peers filled and not final
      if (updates.rekanPnsId && updates.rekanPppkId && editTarget.status !== 'FINAL' && updates.status !== 'FINAL') {
        updates.status = 'DALAM_PENILAIAN';
      }

      updatePenugasanPenilai(
        editTarget.id,
        updates,
        activePegawai?.nip || 'user',
        activePegawai?.nama || 'User'
      );

      setEditModalOpen(false);
      setEditTarget(null);
      safeRefresh();
      safeShowToast(`Penetapan penilai untuk ${editTarget.pppkNama} berhasil diperbarui.`, 'success');
    } catch (err: any) {
      safeShowToast(err.message || 'Gagal memperbarui penugasan penilai.', 'error');
    }
  };

  // Open Delete / Reset Modal
  const handleOpenDelete = (a: PPPKPenugasanPenilai, type: 'DELETE_ASSIGNMENT' | 'RESET_PEERS') => {
    setDeleteTarget(a);
    setDeleteActionType(type);
    setDeleteModalOpen(true);
  };

  // Confirm Delete / Reset
  const handleConfirmDelete = () => {
    if (!deleteTarget) return;

    try {
      if (deleteActionType === 'DELETE_ASSIGNMENT') {
        deletePenugasanPenilai(
          deleteTarget.id,
          activePegawai?.nip || 'admin',
          activePegawai?.nama || 'Admin SDM'
        );
        safeShowToast(`Penugasan penilai untuk ${deleteTarget.pppkNama} berhasil dihapus dari sistem.`, 'info');
      } else {
        resetRekanKerja(
          deleteTarget.id,
          activePegawai?.nip || 'pejabat',
          activePegawai?.nama || 'Pejabat Penilai'
        );
        safeShowToast(`Penetapan rekan kerja untuk ${deleteTarget.pppkNama} berhasil direset/dikosongkan.`, 'info');
      }

      setDeleteModalOpen(false);
      setDeleteTarget(null);
      safeRefresh();
    } catch (err: any) {
      safeShowToast(err.message || 'Gagal memproses aksi.', 'error');
    }
  };

  return (
    <div className="space-y-6 animate-fade-in">
      
      {/* Header Info Banner */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-indigo-600 text-white">
              Submenu 2
            </span>
            <span className="text-xs text-slate-500 font-bold">
              {isPppkRole ? 'Usulan Pejabat Penilai & Atasan Langsung' : 'Workflow Penetapan Penilai 360°'}
            </span>
          </div>
          <h3 className="text-lg font-black text-slate-900 mt-1">
            {isPppkRole ? 'Pejabat Penilai & Atasan Langsung' : 'Penetapan Pejabat Penilai & Rekan Kerja'}
          </h3>
          <p className="text-xs text-slate-600">
            {isPppkRole
              ? 'Usulkan atau pantau penetapan Pejabat Penilai dan Atasan Langsung Anda pada periode penilaian ini.'
              : 'Setiap PPPK dinilai oleh 1 Pejabat Penilai (60%) + 1 Rekan PNS (20%) + 1 Rekan PPPK (20%).'}
          </p>
        </div>

        {/* Selected Assignment Selector if Admin / Pejabat */}
        {(activeRole === 'ADMIN' || activeRole === 'PEJABAT_PENILAI') && roleScopedAssignments.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 bg-slate-50 p-2 rounded-xl border border-slate-200">
            <span className="text-xs font-bold text-slate-500">Pilih Subjek PPPK:</span>
            <SearchableAssignmentSelect
              assignments={roleScopedAssignments}
              value={activeAssignment?.id || ''}
              onChange={(assignId) => {
                setActiveAssignId(assignId);
                const a = roleScopedAssignments.find(x => x.id === assignId);
                if (a) {
                  setSelectedPnsNip(a.rekanPnsId || '');
                  setSelectedPppkNip(a.rekanPppkId || '');
                  setSelectedAtasanNip(a.atasanPejabatPenilaiId || '');
                }
              }}
              placeholder="-- Pilih Subjek PPPK --"
              searchPlaceholder="Ketik Nama atau NIP PPPK..."
            />
          </div>
        )}
      </div>

      {/* SECTION 0: PPPK VIEW OF THEIR CURRENT EVALUATOR TEAM */}
      {isPppkRole && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="p-4 bg-gradient-to-r from-indigo-950 to-slate-900 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="text-[11px] font-bold uppercase tracking-wider text-indigo-300">
                Pejabat Penilai Periode {effectivePeriod?.name || ''}
              </div>
              <h4 className="text-base font-black mt-0.5">
                Informasi Penilai & Atasan Langsung ({activePegawai?.nama || '-'})
              </h4>
            </div>
            <span className={`px-3 py-1 rounded-full text-[11px] font-black self-start sm:self-center ${
              !activeAssignment
                ? 'bg-amber-500/20 text-amber-200 border border-amber-400/40'
                : activeAssignment.status === 'FINAL' || activeAssignment.status === 'DALAM_PENILAIAN' || activeAssignment.status === 'DISETUJUI'
                ? 'bg-emerald-500/20 text-emerald-200 border border-emerald-400/40'
                : activeAssignment.status === 'DITOLAK'
                ? 'bg-rose-500/20 text-rose-200 border border-rose-400/40'
                : 'bg-amber-500/20 text-amber-200 border border-amber-400/40'
            }`}>
              Status: {activeAssignment ? activeAssignment.status.replace(/_/g, ' ') : 'BELUM DIUSULKAN'}
            </span>
          </div>

          {activeAssignment?.catatanVerifikasiAdmin && (
            <div className={`mx-5 mt-4 p-3 rounded-xl border text-xs flex items-start gap-2 ${
              activeAssignment.status === 'DITOLAK'
                ? 'bg-rose-50 border-rose-200 text-rose-800'
                : 'bg-emerald-50 border-emerald-200 text-emerald-800'
            }`}>
              <i className={`bi ${activeAssignment.status === 'DITOLAK' ? 'bi-exclamation-triangle-fill text-rose-600' : 'bi-info-circle-fill text-emerald-600'} text-sm mt-0.5`}></i>
              <div>
                <span className="font-bold">Catatan Verifikasi Admin SDM: </span>
                <span>{activeAssignment.catatanVerifikasiAdmin}</span>
              </div>
            </div>
          )}

          <div className="p-5 grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* Pejabat Penilai / Atasan Langsung */}
            <div className="p-4 rounded-xl bg-blue-50/60 border border-blue-200/80 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-black uppercase tracking-wider text-blue-700">Pejabat Penilai / Atasan Langsung</span>
              </div>
              {activeAssignment?.pejabatPenilaiNama ? (
                <>
                  <div className="text-xs font-black text-slate-900">{activeAssignment.pejabatPenilaiNama}</div>
                  <div className="text-[11px] font-mono text-slate-500">NIP: {activeAssignment.pejabatPenilaiNip || activeAssignment.pejabatPenilaiId}</div>
                  <div className="text-[11px] text-slate-600">{activeAssignment.pejabatPenilaiJabatan}</div>
                  <span className="inline-block px-2 py-0.5 rounded text-[10px] font-bold bg-blue-100 text-blue-800">
                    {activeAssignment.jenisPejabatPenilai === 'KETUA_TIM_KERJA' ? 'Ketua Tim Kerja' : 'Pejabat Manajerial'}
                  </span>
                </>
              ) : (
                <div className="text-xs text-amber-700 font-semibold py-2">
                  Belum dipilih. Silakan ajukan Pejabat Penilai melalui formulir di bawah.
                </div>
              )}
            </div>

            {/* Atasan Pejabat Penilai */}
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-black uppercase tracking-wider text-slate-600">Atasan Pejabat Penilai</span>
                <span className="px-1.5 py-0.5 rounded bg-slate-200 text-slate-700 text-[9px] font-bold">Mengetahui</span>
              </div>
              {activeAssignment?.atasanPejabatPenilaiNama ? (
                <>
                  <div className="text-xs font-black text-slate-900">{activeAssignment.atasanPejabatPenilaiNama}</div>
                  <div className="text-[11px] font-mono text-slate-500">NIP: {activeAssignment.atasanPejabatPenilaiNip || activeAssignment.atasanPejabatPenilaiId}</div>
                  <div className="text-[11px] text-slate-600">{activeAssignment.atasanPejabatPenilaiJabatan}</div>
                </>
              ) : (
                <div className="text-xs text-slate-500 italic py-2">
                  Belum ditentukan (opsional saat pengusulan).
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* SECTION 1: PPPK PERSPECTIVE (USULKAN PEJABAT PENILAI & ATASAN LANGSUNG) */}
      {(isPppkRole || activeRole === 'ADMIN') && (() => {
        const isLockedForPppk = isPppkRole && Boolean(
          activeAssignment &&
          (activeAssignment.status === 'DISETUJUI' ||
            activeAssignment.status === 'DALAM_PENILAIAN' ||
            activeAssignment.status === 'FINAL')
        );
        const rawPejabatBase = (pnsList.length > 0 ? pnsList : effectiveAllPegawai).filter(
          p => !activePegawai || !isSameNip(p.nip, activePegawai.nip)
        );
        const hasSameUnitPejabat = Boolean(
          activePegawai?.unitKerja &&
          !isGenericRootUnit(activePegawai.unitKerja) &&
          rawPejabatBase.some(p => isPegawaiInSameUnitKerja(p, activePegawai.unitKerja))
        );
        const pejabatOptions = (onlyMyUnitProposal && hasSameUnitPejabat)
          ? rawPejabatBase.filter(p => isPegawaiInSameUnitKerja(p, activePegawai?.unitKerja))
          : rawPejabatBase;
        const atasanOptions = rawPejabatBase.filter(
          p => !selectedPejabatNip || !isSameNip(p.nip, selectedPejabatNip)
        );

        return (
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="p-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between flex-wrap gap-2">
              <div className="flex items-center gap-2">
                <span className="w-6 h-6 rounded-full bg-amber-600 text-white flex items-center justify-center font-bold text-xs">
                  1
                </span>
                <h4 className="text-sm font-black text-slate-800">
                  Formulir Pemilihan & Pengusulan Pejabat Penilai / Atasan Langsung (oleh PPPK)
                </h4>
              </div>
              <span className="text-xs text-slate-500 font-semibold">
                Pegawai: <strong className="text-slate-800">{activePegawai?.nama || '-'}</strong>
              </span>
            </div>

            {isLockedForPppk ? (
              <div className="p-6 text-xs text-emerald-900 bg-emerald-50/60 flex items-start gap-3">
                <i className="bi bi-lock-fill text-emerald-600 text-lg shrink-0 mt-0.5"></i>
                <div>
                  <div className="font-black text-sm text-emerald-950">Pejabat Penilai Telah Disetujui & Terkunci</div>
                  <p className="mt-1 text-emerald-800 leading-relaxed">
                    Pejabat Penilai Anda untuk periode ini adalah <strong>{activeAssignment?.pejabatPenilaiNama}</strong> (Status: <strong>{activeAssignment?.status.replace(/_/g, ' ')}</strong>).
                    Jika terdapat perubahan struktur organisasi atau kesalahan penunjukan, silakan hubungi Admin SDM untuk penyesuaian.
                  </p>
                </div>
              </div>
            ) : (
              <form onSubmit={handleUsulkan} className="p-6 space-y-5">
                
                {/* Radio: Jenis Pejabat Penilai */}
                <div className="space-y-2">
                  <label className="text-xs font-black text-slate-700 uppercase tracking-wider block">
                    Jenis Pejabat Penilai Kinerja / Atasan Langsung:
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-w-xl">
                    
                    <label className={`p-3 rounded-xl border flex items-center gap-3 cursor-pointer transition-all ${
                      jenisPejabat === 'KETUA_TIM_KERJA'
                        ? 'border-indigo-600 bg-indigo-50/50 text-indigo-950 font-bold'
                        : 'border-slate-200 hover:bg-slate-50 text-slate-700'
                    }`}>
                      <input
                        type="radio"
                        name="jenisPejabat"
                        checked={jenisPejabat === 'KETUA_TIM_KERJA'}
                        onChange={() => setJenisPejabat('KETUA_TIM_KERJA')}
                        className="w-4 h-4 text-indigo-600 focus:ring-indigo-500"
                      />
                      <div>
                        <div className="text-xs font-black">Ketua Tim Kerja</div>
                        <div className="text-[11px] text-slate-500">Pimpinan tim fungsional operasional</div>
                      </div>
                    </label>

                    <label className={`p-3 rounded-xl border flex items-center gap-3 cursor-pointer transition-all ${
                      jenisPejabat === 'PEJABAT_MANAJERIAL'
                        ? 'border-indigo-600 bg-indigo-50/50 text-indigo-950 font-bold'
                        : 'border-slate-200 hover:bg-slate-50 text-slate-700'
                    }`}>
                      <input
                        type="radio"
                        name="jenisPejabat"
                        checked={jenisPejabat === 'PEJABAT_MANAJERIAL'}
                        onChange={() => setJenisPejabat('PEJABAT_MANAJERIAL')}
                        className="w-4 h-4 text-indigo-600 focus:ring-indigo-500"
                      />
                      <div>
                        <div className="text-xs font-black">Pejabat Manajerial / Struktural</div>
                        <div className="text-[11px] text-slate-500">Koordinator / Direktur / Atasan Langsung</div>
                      </div>
                    </label>

                  </div>
                </div>

                {/* Select Pejabat Penilai / Atasan Langsung (Searchable by Name or NIP) */}
                <div className="space-y-3 max-w-4xl">
                  {hasSameUnitPejabat && (
                    <label className="inline-flex items-center gap-2 text-xs font-bold text-indigo-800 bg-indigo-50 px-3 py-1.5 rounded-xl border border-indigo-200 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={onlyMyUnitProposal}
                        onChange={(e) => setOnlyMyUnitProposal(e.target.checked)}
                        className="rounded text-indigo-600 focus:ring-indigo-500"
                      />
                      <span>Hanya tampilkan Pejabat dari Unit Kerja saya ({activePegawai?.unitKerja})</span>
                    </label>
                  )}

                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                    <div className="space-y-2">
                      <label className="text-xs font-black text-slate-700 uppercase tracking-wider block">
                        1. Pilih Pejabat Penilai / Atasan Langsung <span className="text-rose-600">*</span>
                      </label>
                      <SearchablePegawaiSelect
                        options={pejabatOptions}
                        value={selectedPejabatNip}
                        onChange={(nip) => setSelectedPejabatNip(nip)}
                        placeholder="-- Ketik Nama atau NIP Pejabat Penilai --"
                        searchPlaceholder="Ketik Nama atau NIP Pejabat Penilai..."
                        preferredUnitKerja={activePegawai?.unitKerja}
                        required
                      />
                      <p className="text-[11px] text-slate-500">
                        Menilai capaian RHK (Hasil Kerja), mengisi 28 butir perilaku (bobot 60%), dan menetapkan rekan penilai 360°.
                      </p>
                    </div>

                    {/* Select Atasan Pejabat Penilai */}
                    <div className="space-y-2">
                      <label className="text-xs font-black text-slate-700 uppercase tracking-wider block">
                        2. Pilih Atasan Pejabat Penilai (Opsional)
                      </label>
                      <SearchablePegawaiSelect
                        options={atasanOptions}
                        value={selectedPppkAtasanNip}
                        onChange={(nip) => setSelectedPppkAtasanNip(nip)}
                        placeholder="-- Ketik Nama atau NIP Atasan (Opsional) --"
                        searchPlaceholder="Ketik Nama atau NIP Atasan Pejabat..."
                        preferredUnitKerja={activePegawai?.unitKerja}
                      />
                      <p className="text-[11px] text-slate-500">
                        Pejabat struktural setingkat lebih tinggi (mengetahui dokumen hasil evaluasi akhir).
                      </p>
                    </div>
                  </div>
                </div>

                {/* Preview Selected Pejabat Info */}
                {selectedPejabatNip && (
                  <div className="bg-indigo-50/50 p-4 rounded-xl border border-indigo-100 max-w-2xl text-xs space-y-1">
                    {(() => {
                      const target = effectiveAllPegawai.find(p => isSameNip(p.nip, selectedPejabatNip));
                      return target ? (
                        <>
                          <div className="text-[10px] font-black uppercase tracking-wider text-indigo-600">Pratinjau Pejabat Penilai Terpilih</div>
                          <div className="font-black text-indigo-900">{target.nama}</div>
                          <div className="text-slate-600 font-mono">NIP: {target.nip}</div>
                          <div className="text-slate-600">Jabatan: {target.jabatan}</div>
                          <div className="text-slate-600">Unit: {target.unitKerja}</div>
                        </>
                      ) : null;
                    })()}
                  </div>
                )}

                <button
                  type="submit"
                  className="px-5 py-2.5 rounded-xl bg-indigo-600 text-white font-black text-xs hover:bg-indigo-700 transition-all shadow-md shadow-indigo-900/20 flex items-center gap-2 cursor-pointer"
                >
                  <i className="bi bi-send-fill"></i>
                  {activeAssignment ? 'Perbarui Usulan Pejabat Penilai' : 'Kirim Usulan Pejabat Penilai'}
                </button>

              </form>
            )}
          </div>
        );
      })()}

      {/* SECTION 2: ADMIN & PEJABAT PENILAI MANAGEMENT TABLE */}
      {(activeRole === 'ADMIN' || activeRole === 'PEJABAT_PENILAI') && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="p-4 bg-slate-50 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="w-6 h-6 rounded-full bg-blue-600 text-white flex items-center justify-center font-bold text-xs">
                2
              </span>
              <div>
                <h4 className="text-sm font-black text-slate-800">
                  {activeRole === 'ADMIN'
                    ? 'Daftar & Pengelolaan Penetapan Penilai 360° (Kewenangan Admin SDM)'
                    : 'Daftar PPPK Bawahan Anda & Penetapan Rekan Kerja'}
                </h4>
                {activeRole === 'PEJABAT_PENILAI' && activePegawai?.unitKerja && (
                  <p className="text-[11px] text-slate-500">
                    Unit Kerja: <strong className="text-slate-700">{activePegawai.unitKerja}</strong> (Hanya menampilkan bawahan langsung Anda)
                  </p>
                )}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <i className="bi bi-search text-slate-400 text-xs absolute left-3 top-1/2 -translate-y-1/2"></i>
                <input
                  type="text"
                  value={tableSearchQuery}
                  onChange={(e) => setTableSearchQuery(e.target.value)}
                  placeholder="Ketik Nama atau NIP..."
                  className="pl-8 pr-3 py-1.5 rounded-xl border border-slate-300 bg-white text-xs font-medium focus:outline-none focus:ring-2 focus:ring-indigo-500 w-52"
                />
              </div>

              {activeRole === 'ADMIN' && (
                <select
                  value={tableUnitFilter}
                  onChange={(e) => setTableUnitFilter(e.target.value)}
                  className="px-3 py-1.5 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500 max-w-[210px]"
                >
                  <option value="ALL">Semua Unit Kerja</option>
                  {unitOptions.map(u => (
                    <option key={u} value={u}>{u}</option>
                  ))}
                </select>
              )}

              <button
                type="button"
                onClick={() => {
                  setAddPppkNip('');
                  setAddPejabatNip(activeRole === 'PEJABAT_PENILAI' && activePegawai ? activePegawai.nip : '');
                  setAddPnsNip('');
                  setAddPppkPeerNip('');
                  setAddAtasanNip('');
                  setAddInitialStatus('DISETUJUI');
                  setOnlyUnitAddPppk(activeRole === 'PEJABAT_PENILAI' && !isGenericRootUnit(activePegawai?.unitKerja));
                  setAddModalOpen(true);
                }}
                className="px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs shadow-md shadow-indigo-600/20 flex items-center gap-1.5 transition-all cursor-pointer shrink-0"
              >
                <i className="bi bi-person-plus-fill"></i>
                <span>+ Tambah Penugasan Baru</span>
              </button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-100 text-slate-700 uppercase font-black text-[11px] border-b border-slate-200">
                  <th className="py-3 px-4">PPPK Pengusul</th>
                  <th className="py-3 px-4">Pejabat Penilai</th>
                  <th className="py-3 px-4">Rekan Penilai (PNS & PPPK)</th>
                  <th className="py-3 px-4 text-center">Status</th>
                  <th className="py-3 px-4 text-center">Aksi Kelola</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {filteredTableAssignments.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-slate-400">
                      {tableSearchQuery.trim()
                        ? `Tidak ada data penugasan yang cocok dengan "${tableSearchQuery}".`
                        : activeRole === 'PEJABAT_PENILAI'
                        ? 'Belum ada bawahan PPPK yang ditugaskan kepada Anda pada periode ini. Klik "+ Tambah Penugasan Baru" untuk menambahkan bawahan dari unit kerja Anda.'
                        : 'Tidak ada usulan atau penugasan pada periode ini.'}
                    </td>
                  </tr>
                ) : (
                  filteredTableAssignments.map(a => (
                    <tr key={a.id} className="hover:bg-slate-50 transition-colors">
                      <td className="py-3 px-4">
                        <div className="font-bold text-slate-900">{a.pppkNama}</div>
                        <div className="text-slate-500 font-mono text-[11px]">NIP: {a.pppkNip}</div>
                        <div className="text-[11px] text-slate-600">{a.pppkJabatan}</div>
                        {a.pppkUnitKerja && (
                          <div className="text-[10px] text-indigo-700 font-semibold mt-0.5">{a.pppkUnitKerja}</div>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-bold text-indigo-900">{a.pejabatPenilaiNama}</div>
                        <div className="text-slate-500 text-[11px]">{a.pejabatPenilaiJabatan}</div>
                        <span className="inline-block mt-0.5 px-2 py-0.5 rounded text-[10px] font-bold bg-slate-100 text-slate-700">
                          {a.jenisPejabatPenilai === 'KETUA_TIM_KERJA' ? 'Ketua Tim Kerja' : 'Pejabat Manajerial'}
                        </span>
                      </td>
                      <td className="py-3 px-4">
                        {a.rekanPnsNama || a.rekanPppkNama ? (
                          <div className="space-y-1">
                            {a.rekanPnsNama && (
                              <div className="flex items-center gap-1.5 text-[11px]">
                                <span className="px-1.5 py-0.5 rounded bg-blue-100 text-blue-800 font-bold text-[9px]">PNS</span>
                                <span className="font-semibold text-slate-800">{a.rekanPnsNama}</span>
                              </div>
                            )}
                            {a.rekanPppkNama && (
                              <div className="flex items-center gap-1.5 text-[11px]">
                                <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 font-bold text-[9px]">PPPK</span>
                                <span className="font-semibold text-slate-800">{a.rekanPppkNama}</span>
                              </div>
                            )}
                          </div>
                        ) : (
                          <span className="text-[11px] text-amber-700 bg-amber-50 px-2 py-0.5 rounded border border-amber-200 font-medium">
                            Belum Ditetapkan
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-center">
                        <span className={`px-2.5 py-1 rounded-full text-[11px] font-black ${
                          a.status === 'DISETUJUI' || a.status === 'DALAM_PENILAIAN' || a.status === 'FINAL'
                            ? 'bg-emerald-100 text-emerald-800'
                            : a.status === 'MENUNGGU_VERIFIKASI'
                            ? 'bg-amber-100 text-amber-800'
                            : 'bg-rose-100 text-rose-800'
                        }`}>
                          {a.status}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-center">
                        <div className="flex items-center justify-center gap-1.5 flex-wrap">
                          {/* Admin Approve / Reject if waiting verification */}
                          {activeRole === 'ADMIN' && a.status === 'MENUNGGU_VERIFIKASI' && (
                            <>
                              <button
                                onClick={() => handleAdminApprove(a)}
                                title="Setujui Usulan"
                                className="px-2.5 py-1 bg-emerald-600 text-white rounded-lg font-bold text-xs hover:bg-emerald-700 shadow-sm transition-all"
                              >
                                Setujui
                              </button>
                              <button
                                onClick={() => {
                                  setVerifTarget(a);
                                  setVerifModalOpen(true);
                                }}
                                title="Tolak Usulan"
                                className="px-2.5 py-1 bg-rose-600 text-white rounded-lg font-bold text-xs hover:bg-rose-700 shadow-sm transition-all"
                              >
                                Tolak
                              </button>
                            </>
                          )}

                          {/* Edit Button for Admin & Pejabat Penilai */}
                          <button
                            type="button"
                            onClick={() => handleOpenEdit(a)}
                            title={activeRole === 'ADMIN' ? 'Edit Seluruh Penugasan' : 'Edit Rekan Kerja Penilai'}
                            className="px-2.5 py-1 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 rounded-lg font-bold text-xs border border-indigo-200 flex items-center gap-1 transition-all"
                          >
                            <i className="bi bi-pencil-square"></i>
                            <span>Edit</span>
                          </button>

                          {/* Delete / Reset Button */}
                          {activeRole === 'ADMIN' ? (
                            <button
                              type="button"
                              onClick={() => handleOpenDelete(a, 'DELETE_ASSIGNMENT')}
                              title="Hapus Penugasan Penilai dari Sistem"
                              className="px-2.5 py-1 bg-rose-50 text-rose-700 hover:bg-rose-100 rounded-lg font-bold text-xs border border-rose-200 flex items-center gap-1 transition-all"
                            >
                              <i className="bi bi-trash3"></i>
                              <span>Hapus</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleOpenDelete(a, 'RESET_PEERS')}
                              disabled={!a.rekanPnsId && !a.rekanPppkId}
                              title={a.rekanPnsId || a.rekanPppkId ? 'Reset / Kosongkan Rekan Penilai' : 'Rekan belum dipilih'}
                              className="px-2.5 py-1 bg-amber-50 text-amber-700 hover:bg-amber-100 disabled:opacity-40 disabled:hover:bg-amber-50 rounded-lg font-bold text-xs border border-amber-200 flex items-center gap-1 transition-all"
                            >
                              <i className="bi bi-arrow-counterclockwise"></i>
                              <span>Reset Rekan</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SECTION 3: PEJABAT PENILAI ASSIGNING 1 REKAN PNS + 1 REKAN PPPK */}
      {(activeRole === 'PEJABAT_PENILAI' || activeRole === 'ADMIN') && activeAssignment && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="p-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="w-6 h-6 rounded-full bg-purple-600 text-white flex items-center justify-center font-bold text-xs">
                3
              </span>
              <h4 className="text-sm font-black text-slate-800">
                Penetapan Rekan Kerja (1 Rekan PNS + 1 Rekan PPPK) oleh Pejabat Penilai
              </h4>
            </div>
            <span className="text-xs font-bold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded border border-indigo-200">
              Subjek: {activeAssignment.pppkNama}
            </span>
          </div>

          <form onSubmit={handleSimpanRekan} className="p-6 space-y-6">
            
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              
              {/* Rekan Kerja PNS (Bobot 20%) */}
              <div className="bg-teal-50/40 p-5 rounded-2xl border border-teal-200/80 space-y-3">
                <div className="flex items-center justify-between">
                  <h5 className="text-xs font-black text-teal-900 uppercase tracking-wider flex items-center gap-1.5">
                    <i className="bi bi-person-badge-fill text-teal-600"></i>
                    1. Rekan Kerja PNS (Bobot 20%)
                  </h5>
                  <span className="text-[10px] font-bold bg-teal-200/60 text-teal-800 px-2 py-0.5 rounded">
                    Wajib PNS
                  </span>
                </div>

                <SearchablePegawaiSelect
                  options={pnsList.filter(p => !isSameNip(p.nip, activeAssignment.pppkDinilaiId))}
                  value={selectedPnsNip || activeAssignment.rekanPnsId || ''}
                  onChange={(nip) => setSelectedPnsNip(nip)}
                  placeholder="-- Ketik Nama atau NIP Rekan Kerja PNS --"
                  searchPlaceholder="Ketik Nama atau NIP PNS..."
                  preferredUnitKerja={activeAssignment.pppkUnitKerja}
                />

                <p className="text-[11px] text-teal-700/80">
                  Rekan kerja PNS yang ditunjuk akan mengisi kuesioner 28 pertanyaan perilaku secara independen.
                </p>
              </div>

              {/* Rekan Kerja PPPK (Bobot 20%) */}
              <div className="bg-purple-50/40 p-5 rounded-2xl border border-purple-200/80 space-y-3">
                <div className="flex items-center justify-between">
                  <h5 className="text-xs font-black text-purple-900 uppercase tracking-wider flex items-center gap-1.5">
                    <i className="bi bi-people-fill text-purple-600"></i>
                    2. Rekan Kerja PPPK (Bobot 20%)
                  </h5>
                  <span className="text-[10px] font-bold bg-purple-200/60 text-purple-800 px-2 py-0.5 rounded">
                    Wajib PPPK
                  </span>
                </div>

                <SearchablePegawaiSelect
                  options={pppkList.filter(p => !isSameNip(p.nip, activeAssignment.pppkDinilaiId))}
                  value={selectedPppkNip || activeAssignment.rekanPppkId || ''}
                  onChange={(nip) => setSelectedPppkNip(nip)}
                  placeholder="-- Ketik Nama atau NIP Rekan Kerja PPPK --"
                  searchPlaceholder="Ketik Nama atau NIP PPPK..."
                  preferredUnitKerja={activeAssignment.pppkUnitKerja}
                />

                <p className="text-[11px] text-purple-700/80">
                  Rekan kerja PPPK tidak boleh merupakan pegawai yang sedang dinilai (harus rekan sejawat lain).
                </p>
              </div>

            </div>

            {/* Atasan Pejabat Penilai Kinerja */}
            <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-2 max-w-2xl">
              <label className="text-xs font-black text-slate-700 uppercase tracking-wider block">
                Atasan Pejabat Penilai Kinerja (Mengetahui Dokumen Evaluasi):
              </label>
              <SearchablePegawaiSelect
                options={pnsList}
                value={selectedAtasanNip || activeAssignment.atasanPejabatPenilaiId || ''}
                onChange={(nip) => setSelectedAtasanNip(nip)}
                placeholder="-- Ketik Nama atau NIP Atasan Pejabat Penilai --"
                searchPlaceholder="Ketik Nama atau NIP Atasan..."
                preferredUnitKerja={activeAssignment.pppkUnitKerja}
              />
            </div>

            <div className="flex items-center justify-between pt-2 flex-wrap gap-3">
              <button
                type="submit"
                className="px-6 py-2.5 rounded-xl bg-purple-700 text-white font-black text-xs hover:bg-purple-800 transition-all shadow-md shadow-purple-900/20 flex items-center gap-2"
              >
                <i className="bi bi-check2-all"></i>
                Simpan & Tetapkan Rekan Kerja Penilai
              </button>

              <div className="flex items-center gap-2">
                {(activeAssignment.rekanPnsId || activeAssignment.rekanPppkId) && (
                  <button
                    type="button"
                    onClick={() => handleOpenDelete(activeAssignment, 'RESET_PEERS')}
                    className="px-3 py-2 rounded-xl text-xs font-bold text-amber-700 bg-amber-50 hover:bg-amber-100 border border-amber-200 flex items-center gap-1.5 transition-all"
                  >
                    <i className="bi bi-arrow-counterclockwise"></i>
                    Reset Rekan
                  </button>
                )}
                {activeRole === 'ADMIN' && (
                  <button
                    type="button"
                    onClick={() => handleOpenDelete(activeAssignment, 'DELETE_ASSIGNMENT')}
                    className="px-3 py-2 rounded-xl text-xs font-bold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 flex items-center gap-1.5 transition-all"
                  >
                    <i className="bi bi-trash3"></i>
                    Hapus Penugasan
                  </button>
                )}
              </div>
            </div>

          </form>
        </div>
      )}

      {/* Rejection Modal */}
      {verifModalOpen && verifTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-fade-in">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4 border border-slate-200">
            <h4 className="text-sm font-black text-slate-900 flex items-center gap-2">
              <i className="bi bi-x-circle-fill text-rose-500"></i>
              Tolak Usulan Pejabat Penilai
            </h4>
            <p className="text-xs text-slate-600">
              Pengusul: <strong>{verifTarget.pppkNama}</strong>
            </p>
            <div className="space-y-1">
              <label className="text-xs font-bold text-slate-700">Alasan Penolakan (Wajib Diisi):</label>
              <textarea
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder="Contoh: Pejabat yang diusulkan bukan ketua tim yang menaungi substansi tugas PPPK bersangkutan."
                rows={3}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs focus:ring-2 focus:ring-rose-500 focus:outline-none"
              ></textarea>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setVerifModalOpen(false)}
                className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleAdminReject}
                className="px-4 py-2 rounded-xl text-xs font-black text-white bg-rose-600 hover:bg-rose-700"
              >
                Konfirmasi Penolakan
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Assignment Modal (Admin SDM & Pejabat Penilai) */}
      {editModalOpen && editTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-fade-in">
          <div className="bg-white rounded-2xl max-w-xl w-full p-6 shadow-2xl space-y-5 border border-slate-200 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h4 className="text-base font-black text-slate-900 flex items-center gap-2">
                <i className="bi bi-pencil-square text-indigo-600"></i>
                Edit Penetapan Penilai (360°)
              </h4>
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black bg-indigo-50 text-indigo-700 border border-indigo-200">
                {activeRole === 'ADMIN' ? 'Admin Full Access' : 'Pejabat Penilai'}
              </span>
            </div>

            <div className="bg-slate-50 p-3 rounded-xl border border-slate-200 text-xs space-y-1">
              <div className="font-bold text-slate-800">
                Pegawai PPPK: <span className="text-indigo-700">{editTarget.pppkNama}</span>
              </div>
              <div className="text-slate-500 font-mono text-[11px]">NIP: {editTarget.pppkNip}</div>
              <div className="text-slate-600 text-[11px]">{editTarget.pppkJabatan} - {editTarget.pppkUnitKerja || 'DJKI'}</div>
            </div>

            <form onSubmit={handleSaveEdit} className="space-y-4 text-xs">
              
              {/* Admin-only: Pejabat Penilai, Jenis Jabatan, Status */}
              {activeRole === 'ADMIN' && (
                <div className="p-3.5 bg-indigo-50/50 rounded-xl border border-indigo-200 space-y-3">
                  <div className="font-bold text-indigo-950 text-xs flex items-center gap-1.5">
                    <i className="bi bi-shield-check text-indigo-600"></i>
                    Kewenangan Pejabat Penilai (Admin SDM)
                  </div>
                  
                  <div className="space-y-1">
                    <label className="font-bold text-slate-700">Pejabat Penilai:</label>
                    <SearchablePegawaiSelect
                      options={effectiveAllPegawai}
                      value={editPejabatNip}
                      onChange={(nip) => setEditPejabatNip(nip)}
                      placeholder="-- Ketik Nama atau NIP Pejabat Penilai --"
                      searchPlaceholder="Ketik Nama atau NIP..."
                      preferredUnitKerja={editTarget.pppkUnitKerja}
                      allowClear={false}
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label className="font-bold text-slate-700">Jenis Jabatan Penilai:</label>
                      <select
                        value={editJenisPejabat}
                        onChange={(e) => setEditJenisPejabat(e.target.value as PPPKJenisPejabatPenilai)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white font-medium focus:ring-2 focus:ring-indigo-500"
                      >
                        <option value="KETUA_TIM_KERJA">Ketua Tim Kerja</option>
                        <option value="PEJABAT_MANAJERIAL">Pejabat Manajerial</option>
                      </select>
                    </div>

                    <div className="space-y-1">
                      <label className="font-bold text-slate-700">Status Penugasan:</label>
                      <select
                        value={editStatus}
                        onChange={(e) => setEditStatus(e.target.value as PPPKPenugasanPenilai['status'])}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white font-black text-indigo-800 focus:ring-2 focus:ring-indigo-500"
                      >
                        <option value="MENUNGGU_VERIFIKASI">MENUNGGU_VERIFIKASI</option>
                        <option value="DISETUJUI">DISETUJUI</option>
                        <option value="DALAM_PENILAIAN">DALAM_PENILAIAN</option>
                        <option value="DITOLAK">DITOLAK</option>
                        <option value="FINAL">FINAL</option>
                      </select>
                    </div>
                  </div>
                </div>
              )}

              {/* Rekan PNS & PPPK (Admin SDM & Pejabat Penilai) */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="font-bold text-blue-900 flex items-center gap-1">
                    <span className="w-2 h-2 rounded-full bg-blue-600"></span>
                    Rekan Kerja PNS (Bobot 20%):
                  </label>
                  <SearchablePegawaiSelect
                    options={pnsList.filter(p => !isSameNip(p.nip, editTarget.pppkNip))}
                    value={editPnsNip}
                    onChange={(nip) => setEditPnsNip(nip)}
                    placeholder="-- Ketik Nama / NIP Rekan PNS --"
                    searchPlaceholder="Ketik Nama atau NIP PNS..."
                    preferredUnitKerja={editTarget.pppkUnitKerja}
                  />
                </div>

                <div className="space-y-1">
                  <label className="font-bold text-emerald-900 flex items-center gap-1">
                    <span className="w-2 h-2 rounded-full bg-emerald-600"></span>
                    Rekan Kerja PPPK (Bobot 20%):
                  </label>
                  <SearchablePegawaiSelect
                    options={pppkList.filter(p => !isSameNip(p.nip, editTarget.pppkNip))}
                    value={editPppkNip}
                    onChange={(nip) => setEditPppkNip(nip)}
                    placeholder="-- Ketik Nama / NIP Rekan PPPK --"
                    searchPlaceholder="Ketik Nama atau NIP PPPK..."
                    preferredUnitKerja={editTarget.pppkUnitKerja}
                  />
                </div>
              </div>

              {/* Atasan Pejabat Penilai */}
              <div className="space-y-1">
                <label className="font-bold text-slate-700">Atasan Pejabat Penilai (Mengetahui Dokumen):</label>
                <SearchablePegawaiSelect
                  options={effectiveAllPegawai}
                  value={editAtasanNip}
                  onChange={(nip) => setEditAtasanNip(nip)}
                  placeholder="-- Ketik Nama / NIP Atasan Pejabat --"
                  searchPlaceholder="Ketik Nama atau NIP Atasan..."
                  preferredUnitKerja={editTarget.pppkUnitKerja}
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-4 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => {
                    setEditModalOpen(false);
                    setEditTarget(null);
                  }}
                  className="px-4 py-2 rounded-xl font-bold text-slate-600 hover:bg-slate-100 text-xs"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl font-black text-white bg-indigo-600 hover:bg-indigo-700 text-xs shadow-md shadow-indigo-900/20"
                >
                  Simpan Perubahan
                </button>
              </div>

            </form>
          </div>
        </div>
      )}

      {/* Add New Assignment Modal (Admin & Pejabat Penilai) */}
      {addModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-fade-in">
          <div className="bg-white rounded-2xl max-w-2xl w-full p-6 shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto border border-slate-200">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-indigo-100 text-indigo-600 flex items-center justify-center font-black">
                  <i className="bi bi-person-plus-fill"></i>
                </div>
                <div>
                  <h4 className="text-sm font-black text-slate-900">
                    Tambah Penugasan Penilai & Rekan 360° Baru
                  </h4>
                  <p className="text-[11px] text-slate-500">
                    Periode: {effectivePeriod?.name || 'Aktif'} &bull; Tahun {effectivePeriod?.year}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setAddModalOpen(false)}
                className="w-7 h-7 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 flex items-center justify-center"
              >
                <i className="bi bi-x-lg"></i>
              </button>
            </div>

            <form onSubmit={handleSaveAdd} className="space-y-4 text-xs">
              
              {/* Pegawai PPPK yang Dinilai */}
              {(() => {
                const baseAddPppk = pppkList.length > 0 ? pppkList : effectiveAllPegawai;
                const scopedAddPppk =
                  activeRole === 'PEJABAT_PENILAI' &&
                  onlyUnitAddPppk &&
                  activePegawai?.unitKerja &&
                  !isGenericRootUnit(activePegawai.unitKerja)
                    ? baseAddPppk.filter(p => isPegawaiInSameUnitKerja(p, activePegawai.unitKerja))
                    : baseAddPppk;
                return (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <label className="font-black text-slate-700 uppercase tracking-wider block">
                        1. Pegawai PPPK yang Dinilai: <span className="text-rose-600">*</span>
                      </label>
                      {activeRole === 'PEJABAT_PENILAI' && activePegawai?.unitKerja && !isGenericRootUnit(activePegawai.unitKerja) && (
                        <label className="inline-flex items-center gap-1.5 text-[11px] font-bold text-indigo-700 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={onlyUnitAddPppk}
                            onChange={(e) => setOnlyUnitAddPppk(e.target.checked)}
                            className="rounded text-indigo-600"
                          />
                          <span>Hanya Unit Kerja Saya ({activePegawai.unitKerja})</span>
                        </label>
                      )}
                    </div>
                    <SearchablePegawaiSelect
                      options={scopedAddPppk}
                      value={addPppkNip}
                      onChange={(nip) => setAddPppkNip(nip)}
                      placeholder="-- Ketik Nama atau NIP Pegawai PPPK --"
                      searchPlaceholder="Ketik Nama atau NIP PPPK..."
                      preferredUnitKerja={activePegawai?.unitKerja}
                      required
                    />
                  </div>
                );
              })()}

              {/* Jenis Pejabat Penilai */}
              <div className="space-y-1.5">
                <label className="font-black text-slate-700 uppercase tracking-wider block">
                  2. Jenis Pejabat Penilai:
                </label>
                <div className="grid grid-cols-2 gap-3">
                  <label className={`p-2.5 rounded-xl border flex items-center gap-2 cursor-pointer transition-all ${
                    addJenisPejabat === 'KETUA_TIM_KERJA'
                      ? 'border-indigo-600 bg-indigo-50/50 text-indigo-950 font-bold'
                      : 'border-slate-200 hover:bg-slate-50 text-slate-700'
                  }`}>
                    <input
                      type="radio"
                      name="addJenisPejabat"
                      checked={addJenisPejabat === 'KETUA_TIM_KERJA'}
                      onChange={() => setAddJenisPejabat('KETUA_TIM_KERJA')}
                      className="text-indigo-600"
                    />
                    <div>
                      <div className="font-bold text-xs">Ketua Tim Kerja</div>
                      <div className="text-[10px] text-slate-500">Pimpinan operasional tugas</div>
                    </div>
                  </label>
                  <label className={`p-2.5 rounded-xl border flex items-center gap-2 cursor-pointer transition-all ${
                    addJenisPejabat === 'PEJABAT_MANAJERIAL'
                      ? 'border-indigo-600 bg-indigo-50/50 text-indigo-950 font-bold'
                      : 'border-slate-200 hover:bg-slate-50 text-slate-700'
                  }`}>
                    <input
                      type="radio"
                      name="addJenisPejabat"
                      checked={addJenisPejabat === 'PEJABAT_MANAJERIAL'}
                      onChange={() => setAddJenisPejabat('PEJABAT_MANAJERIAL')}
                      className="text-indigo-600"
                    />
                    <div>
                      <div className="font-bold text-xs">Pejabat Manajerial</div>
                      <div className="text-[10px] text-slate-500">Koordinator / Direktur</div>
                    </div>
                  </label>
                </div>
              </div>

              {/* Pejabat Penilai Kinerja (Atasan 60%) */}
              <div className="space-y-1.5">
                <label className="font-black text-slate-700 uppercase tracking-wider flex items-center justify-between">
                  <span>3. Pejabat Penilai Kinerja (Bobot 60%): <span className="text-rose-600">*</span></span>
                  <span className="text-[10px] font-bold text-indigo-600 bg-indigo-50 px-2 py-0.5 rounded">Atasan Langsung</span>
                </label>
                <SearchablePegawaiSelect
                  options={effectiveAllPegawai}
                  value={addPejabatNip}
                  onChange={(nip) => setAddPejabatNip(nip)}
                  placeholder="-- Ketik Nama atau NIP Pejabat Penilai --"
                  searchPlaceholder="Ketik Nama atau NIP Pejabat..."
                  preferredUnitKerja={activePegawai?.unitKerja}
                  disabled={activeRole === 'PEJABAT_PENILAI'}
                  allowClear={activeRole === 'ADMIN'}
                  required
                />
              </div>

              {/* Penilai Perilaku 360 Box */}
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                <div className="flex items-center gap-2">
                  <i className="bi bi-people-fill text-indigo-600"></i>
                  <span className="font-black text-slate-800 text-xs uppercase tracking-wider">
                    Penilai Perilaku 360° (Rekan Sejawat - Total Bobot 40%)
                  </span>
                </div>
                <p className="text-[11px] text-slate-600 leading-relaxed">
                  Setiap PPPK wajib memiliki 1 Rekan Kerja PNS (Bobot 20%) dan 1 Rekan Kerja PPPK (Bobot 20%) untuk mengisi 7 dimensi perilaku BerAKHLAK.
                </p>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
                  {/* Rekan PNS */}
                  <div className="space-y-1">
                    <label className="font-bold text-blue-900 text-[11px] block">
                      Rekan Kerja PNS (Bobot 20%):
                    </label>
                    <SearchablePegawaiSelect
                      options={pnsList}
                      value={addPnsNip}
                      onChange={(nip) => setAddPnsNip(nip)}
                      placeholder="-- Ketik Nama / NIP Rekan PNS --"
                      searchPlaceholder="Ketik Nama atau NIP PNS..."
                      preferredUnitKerja={activePegawai?.unitKerja}
                    />
                  </div>

                  {/* Rekan PPPK */}
                  <div className="space-y-1">
                    <label className="font-bold text-emerald-900 text-[11px] block">
                      Rekan Kerja PPPK (Bobot 20%):
                    </label>
                    <SearchablePegawaiSelect
                      options={pppkList.filter(p => !addPppkNip || !isSameNip(p.nip, addPppkNip))}
                      value={addPppkPeerNip}
                      onChange={(nip) => setAddPppkPeerNip(nip)}
                      placeholder="-- Ketik Nama / NIP Rekan PPPK --"
                      searchPlaceholder="Ketik Nama atau NIP PPPK..."
                      preferredUnitKerja={activePegawai?.unitKerja}
                    />
                  </div>
                </div>
              </div>

              {/* Atasan Pejabat Penilai */}
              <div className="space-y-1.5">
                <label className="font-black text-slate-700 uppercase tracking-wider block">
                  4. Atasan Pejabat Penilai (Opsional / Koordinator / Direktur):
                </label>
                <SearchablePegawaiSelect
                  options={effectiveAllPegawai}
                  value={addAtasanNip}
                  onChange={(nip) => setAddAtasanNip(nip)}
                  placeholder="-- Ketik Nama / NIP Atasan Pejabat (Opsional) --"
                  searchPlaceholder="Ketik Nama atau NIP Atasan..."
                  preferredUnitKerja={activePegawai?.unitKerja}
                />
              </div>

              {/* Status Penugasan */}
              <div className="space-y-1.5">
                <label className="font-black text-slate-700 uppercase tracking-wider block">
                  5. Status Awal Penugasan:
                </label>
                <select
                  value={addInitialStatus}
                  onChange={(e) => setAddInitialStatus(e.target.value as any)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 font-bold text-slate-900 focus:ring-2 focus:ring-indigo-500"
                >
                  <option value="DISETUJUI">DISETUJUI (Langsung aktif dan siap input rekan/evaluasi)</option>
                  <option value="DALAM_PENILAIAN">DALAM_PENILAIAN (Rekan telah lengkap dan penilaian berjalan)</option>
                  <option value="MENUNGGU_VERIFIKASI">MENUNGGU_VERIFIKASI (Perlu verifikasi formal admin)</option>
                </select>
              </div>

              <div className="flex items-center justify-end gap-2 pt-4 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setAddModalOpen(false)}
                  className="px-4 py-2 rounded-xl font-bold text-slate-600 hover:bg-slate-100 text-xs"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl font-black text-white bg-indigo-600 hover:bg-indigo-700 text-xs shadow-md shadow-indigo-900/20 flex items-center gap-2 cursor-pointer"
                >
                  <i className="bi bi-check-circle-fill"></i>
                  <span>Simpan Penugasan Baru</span>
                </button>
              </div>

            </form>
          </div>
        </div>
      )}

      {/* Delete / Reset Confirmation Modal */}
      {deleteModalOpen && deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-fade-in">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4 border border-slate-200">
            <div className="flex items-center gap-3">
              <div className={`w-10 h-10 rounded-full flex items-center justify-center ${
                deleteActionType === 'DELETE_ASSIGNMENT' ? 'bg-rose-100 text-rose-600' : 'bg-amber-100 text-amber-600'
              }`}>
                <i className={`bi ${deleteActionType === 'DELETE_ASSIGNMENT' ? 'bi-trash3-fill text-lg' : 'bi-arrow-counterclockwise text-lg'}`}></i>
              </div>
              <div>
                <h4 className="text-sm font-black text-slate-900">
                  {deleteActionType === 'DELETE_ASSIGNMENT'
                    ? 'Hapus Penugasan Penilai'
                    : 'Reset Rekan Kerja Penilai'}
                </h4>
                <p className="text-[11px] text-slate-500">Konfirmasi Aksi Manajemen</p>
              </div>
            </div>

            <div className="bg-slate-50 p-3 rounded-xl text-xs space-y-1 text-slate-700 border border-slate-200">
              <div>Pegawai: <strong>{deleteTarget.pppkNama}</strong></div>
              <div className="text-[11px] font-mono text-slate-500">NIP: {deleteTarget.pppkNip}</div>
              {deleteActionType === 'RESET_PEERS' && (
                <div className="text-[11px] text-amber-800 font-semibold pt-1">
                  Rekan saat ini: PNS ({deleteTarget.rekanPnsNama || '-'}), PPPK ({deleteTarget.rekanPppkNama || '-'})
                </div>
              )}
            </div>

            <p className="text-xs text-slate-600 leading-relaxed">
              {deleteActionType === 'DELETE_ASSIGNMENT'
                ? 'Apakah Anda yakin ingin menghapus penugasan penilai ini? Seluruh data tugas penilaian dan kuesioner terkait pada periode ini akan dihapus permanen dari sistem.'
                : 'Apakah Anda yakin ingin mereset penunjukan Rekan PNS & Rekan PPPK untuk pegawai ini? Data rekan kerja akan dikosongkan dan status kembali menjadi DISETUJUI sehingga dapat dipilih ulang.'}
            </p>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => {
                  setDeleteModalOpen(false);
                  setDeleteTarget(null);
                }}
                className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                className={`px-4 py-2 rounded-xl text-xs font-black text-white shadow-md ${
                  deleteActionType === 'DELETE_ASSIGNMENT'
                    ? 'bg-rose-600 hover:bg-rose-700 shadow-rose-900/20'
                    : 'bg-amber-600 hover:bg-amber-700 shadow-amber-900/20'
                }`}
              >
                {deleteActionType === 'DELETE_ASSIGNMENT' ? 'Ya, Hapus Permanen' : 'Ya, Reset Rekan'}
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
};
