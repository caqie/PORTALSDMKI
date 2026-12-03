import React, { useState, useMemo } from 'react';
import { PPPKPenugasanPenilai, Pegawai, EvaluationPeriod } from '../../../types';
import { SimRole } from './RoleAndPeriodSelectorBar';
import {
  calculateEvaluasiAkhir,
  getHasilKerjaDoc,
  getPenilaianPerilakuDoc,
  getAbsensiDetailRows,
  getPenugasanPenilaiList,
  getMasterPeriods,
  isSameNip,
  normalizeNipDigits,
  matchesNameOrNipQuery,
  isPejabatSubordinateAssignment,
  isSameUnitKerja,
  isGenericRootUnit,
  isPegawaiInSameUnitKerja
} from '../../../services/pppkPenilaianModuleService';
import { getAllEmployees } from '../../../services/pppkEvaluationService';

interface PPPKDashboardTabProps {
  activeRole: SimRole;
  activePegawai: Pegawai | null;
  selectedPeriod?: EvaluationPeriod | undefined;
  selectedPeriodId?: string;
  assignments?: PPPKPenugasanPenilai[];
  allEmployees?: Pegawai[];
  onNavigateTab?: (tabKey: string, assignmentId?: string) => void;
  onRefreshData?: () => void;
  onRefreshAll?: () => void;
}

export const PPPKDashboardTab: React.FC<PPPKDashboardTabProps> = ({
  activeRole,
  activePegawai,
  selectedPeriod,
  selectedPeriodId,
  assignments,
  allEmployees,
  onNavigateTab,
  onRefreshData,
  onRefreshAll
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedUnit, setSelectedUnit] = useState('ALL');
  const [subordinateSearch, setSubordinateSearch] = useState('');

  const safeNavigate = (tabKey: string, assignmentId?: string) => {
    if (onNavigateTab) {
      onNavigateTab(tabKey, assignmentId);
    }
  };

  const effectiveEmployees = useMemo(() => {
    if (allEmployees && Array.isArray(allEmployees) && allEmployees.length > 0) return allEmployees;
    return getAllEmployees() || [];
  }, [allEmployees]);

  // Safe assignments list
  const allAssignments = useMemo(() => {
    if (assignments && Array.isArray(assignments) && assignments.length > 0) {
      return assignments;
    }
    const fetched = getPenugasanPenilaiList();
    return Array.isArray(fetched) ? fetched : [];
  }, [assignments]);

  // Safe active period
  const activePeriod = useMemo(() => {
    if (selectedPeriod) return selectedPeriod;
    const rawPeriods = getMasterPeriods();
    const periods = Array.isArray(rawPeriods) ? rawPeriods : [];
    if (selectedPeriodId) {
      return periods.find(p => p?.id === selectedPeriodId) || periods[0];
    }
    return periods[0];
  }, [selectedPeriod, selectedPeriodId]);

  // Filter assignments strictly for selected period
  const periodAssignments = useMemo(() => {
    const list = Array.isArray(allAssignments) ? allAssignments : [];
    if (!activePeriod) return list;
    return (list ?? []).filter(a => a && a.periodeId === activePeriod?.id);
  }, [allAssignments, activePeriod]);

  // Distinct units for filter
  const unitList = useMemo(() => {
    const set = new Set<string>();
    const safeList = Array.isArray(periodAssignments) ? periodAssignments : [];
    (safeList ?? []).forEach(a => {
      if (a?.pppkUnitKerja) set.add(a.pppkUnitKerja);
    });
    effectiveEmployees.forEach(e => {
      if (e?.unitKerja && !isGenericRootUnit(e.unitKerja)) set.add(e.unitKerja);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [periodAssignments, effectiveEmployees]);

  // Filtered by search (Nama or NIP) & unit
  const filteredAssignments = useMemo(() => {
    const safeList = Array.isArray(periodAssignments) ? periodAssignments : [];
    return (safeList ?? []).filter(a => {
      if (!a) return false;
      const matchUnit = selectedUnit === 'ALL' || isSameUnitKerja(a.pppkUnitKerja, selectedUnit) || a.pppkUnitKerja === selectedUnit;
      const matchSearch = matchesNameOrNipQuery(searchQuery, a.pppkNama, a.pppkNip, [
        a.pejabatPenilaiNama,
        a.pejabatPenilaiNip,
        a.pppkUnitKerja,
        a.pppkJabatan
      ]);
      return matchUnit && matchSearch;
    });
  }, [periodAssignments, selectedUnit, searchQuery]);

  // Statistics
  const stats = useMemo(() => {
    const list = Array.isArray(periodAssignments) ? periodAssignments : [];
    const total = list.length;
    const menunggu = (list ?? []).filter(a => a && a.status === 'MENUNGGU_VERIFIKASI').length;
    const dalamPenilaian = (list ?? []).filter(a => a && a.status === 'DALAM_PENILAIAN').length;
    const finalCount = (list ?? []).filter(a => a && a.status === 'FINAL').length;
    const disetujui = (list ?? []).filter(a => a && a.status === 'DISETUJUI').length;

    const progress = total > 0 ? Math.round((finalCount / total) * 100) : 0;
    return { total, menunggu, dalamPenilaian, finalCount, disetujui, progress };
  }, [periodAssignments]);

  // Filter for PEJABAT PENILAI: ONLY their subordinates / unit scope
  const myAssignedPppk = useMemo(() => {
    const list = Array.isArray(periodAssignments) ? periodAssignments : [];
    if (!activePegawai) return [];
    return (list ?? []).filter(a => isPejabatSubordinateAssignment(a, activePegawai, effectiveEmployees));
  }, [periodAssignments, activePegawai, effectiveEmployees]);

  const filteredMyAssignedPppk = useMemo(() => {
    return myAssignedPppk.filter(a =>
      matchesNameOrNipQuery(subordinateSearch, a.pppkNama, a.pppkNip, [a.pppkJabatan, a.pppkUnitKerja])
    );
  }, [myAssignedPppk, subordinateSearch]);

  // Unassigned PPPK in Pejabat Penilai's own Unit Kerja (strictly hidden for other units)
  const unitUnassignedPppk = useMemo(() => {
    if (!activePegawai || isGenericRootUnit(activePegawai.unitKerja)) return [];
    const assignedNips = new Set(
      periodAssignments.map(a => normalizeNipDigits(a.pppkNip || a.pppkDinilaiId)).filter(Boolean)
    );
    return effectiveEmployees.filter(emp => {
      const isPppk = (emp.jenisPegawai || emp.status || '').toUpperCase().includes('PPPK');
      if (!isPppk) return false;
      if (isSameNip(emp.nip, activePegawai.nip)) return false;
      if (!isPegawaiInSameUnitKerja(emp, activePegawai.unitKerja)) return false;
      if (assignedNips.has(normalizeNipDigits(emp.nip))) return false;
      return matchesNameOrNipQuery(subordinateSearch, emp.nama, emp.nip, [emp.jabatan, emp.unitKerja]);
    });
  }, [effectiveEmployees, activePegawai, periodAssignments, subordinateSearch]);

  // Filter for PNS PENILAI: PPPK assigned to this PNS
  const myPnsTasks = useMemo(() => {
    const list = Array.isArray(periodAssignments) ? periodAssignments : [];
    if (!activePegawai) return [];
    return (list ?? []).filter(a => a && (isSameNip(a.rekanPnsId, activePegawai.nip) || isSameNip(a.rekanPnsNip, activePegawai.nip)));
  }, [periodAssignments, activePegawai]);

  // Filter for PPPK PENILAI: PPPK assigned to this PPPK peer
  const myPppkPeerTasks = useMemo(() => {
    const list = Array.isArray(periodAssignments) ? periodAssignments : [];
    if (!activePegawai) return [];
    return (list ?? []).filter(a => a && (isSameNip(a.rekanPppkId, activePegawai.nip) || isSameNip(a.rekanPppkNip, activePegawai.nip)));
  }, [periodAssignments, activePegawai]);

  // My assignment if I am PPPK Dinilai (STRICT: never fall back to another employee)
  const mySelfAssignment = useMemo(() => {
    const list = Array.isArray(periodAssignments) ? periodAssignments : [];
    if (!activePegawai) return undefined;
    return (list ?? []).find(a => a && (isSameNip(a.pppkDinilaiId, activePegawai.nip) || isSameNip(a.pppkNip, activePegawai.nip)));
  }, [periodAssignments, activePegawai]);

  return (
    <div className="space-y-6 animate-fade-in">
      
      {/* 1. ADMIN DASHBOARD VIEW */}
      {activeRole === 'ADMIN' && (
        <div className="space-y-6">
          {/* Headline Statistics Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
            
            <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm flex items-center justify-between">
              <div>
                <p className="text-xs font-bold text-slate-500 uppercase tracking-wider">Total PPPK Terdata</p>
                <h3 className="text-2xl font-black text-slate-900 mt-1">{stats.total}</h3>
                <span className="text-[11px] text-slate-400 font-medium">Periode {selectedPeriod?.semester || 'I'} {selectedPeriod?.year || 2026}</span>
              </div>
              <div className="w-11 h-11 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center text-xl font-bold">
                <i className="bi bi-people-fill"></i>
              </div>
            </div>

            <div className="bg-white p-4 rounded-2xl border border-amber-200/80 shadow-sm flex items-center justify-between bg-amber-50/20">
              <div>
                <p className="text-xs font-bold text-amber-700 uppercase tracking-wider">Menunggu Verifikasi</p>
                <h3 className="text-2xl font-black text-amber-600 mt-1">{stats.menunggu}</h3>
                <span className="text-[11px] text-amber-600/80 font-medium">Usulan Pejabat Penilai</span>
              </div>
              <div className="w-11 h-11 rounded-xl bg-amber-100 text-amber-600 flex items-center justify-center text-xl font-bold">
                <i className="bi bi-hourglass-split"></i>
              </div>
            </div>

            <div className="bg-white p-4 rounded-2xl border border-indigo-200/80 shadow-sm flex items-center justify-between bg-indigo-50/20">
              <div>
                <p className="text-xs font-bold text-indigo-700 uppercase tracking-wider">Dalam Penilaian</p>
                <h3 className="text-2xl font-black text-indigo-600 mt-1">{stats.dalamPenilaian}</h3>
                <span className="text-[11px] text-indigo-600/80 font-medium">Hasil Kerja & Perilaku</span>
              </div>
              <div className="w-11 h-11 rounded-xl bg-indigo-100 text-indigo-600 flex items-center justify-center text-xl font-bold">
                <i className="bi bi-pencil-square"></i>
              </div>
            </div>

            <div className="bg-white p-4 rounded-2xl border border-emerald-200/80 shadow-sm flex items-center justify-between bg-emerald-50/20">
              <div>
                <p className="text-xs font-bold text-emerald-700 uppercase tracking-wider">Final & Terkunci</p>
                <h3 className="text-2xl font-black text-emerald-600 mt-1">{stats.finalCount}</h3>
                <span className="text-[11px] text-emerald-600/80 font-medium">Dokumen Lengkap</span>
              </div>
              <div className="w-11 h-11 rounded-xl bg-emerald-100 text-emerald-600 flex items-center justify-center text-xl font-bold">
                <i className="bi bi-check-circle-fill"></i>
              </div>
            </div>

            <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm flex flex-col justify-center">
              <div className="flex items-center justify-between mb-1">
                <span className="text-xs font-bold text-slate-500 uppercase">Tingkat Penyelesaian</span>
                <span className="text-sm font-black text-blue-600">{stats.progress}%</span>
              </div>
              <div className="w-full bg-slate-100 rounded-full h-2.5 overflow-hidden">
                <div
                  className="bg-blue-600 h-2.5 rounded-full transition-all duration-500"
                  style={{ width: `${stats.progress}%` }}
                ></div>
              </div>
              <span className="text-[10px] text-slate-400 mt-1">{stats.finalCount} dari {stats.total} selesai</span>
            </div>

          </div>

          {/* Quick Actions Bar */}
          <div className="bg-gradient-to-r from-blue-900 to-indigo-900 text-white rounded-2xl p-5 shadow-md flex flex-col md:flex-row items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-xl bg-white/10 flex items-center justify-center text-2xl">
                <i className="bi bi-speedometer2 text-blue-300"></i>
              </div>
              <div>
                <h3 className="text-base font-black">Panel Monitoring Evaluasi PPPK DJKI</h3>
                <p className="text-xs text-blue-200">Kelola penetapan penilai, validasi absensi mesin presensi, dan cetak dokumen evaluasi terintegrasi.</p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={() => safeNavigate('penetapan-penilai')}
                className="px-4 py-2 rounded-xl bg-white text-blue-900 font-black text-xs hover:bg-blue-50 transition-all flex items-center gap-1.5 shadow"
              >
                <i className="bi bi-check2-square"></i>
                Verifikasi Usulan ({stats.menunggu})
              </button>
              <button
                onClick={() => safeNavigate('penilaian-kehadiran')}
                className="px-4 py-2 rounded-xl bg-blue-800/80 text-white font-bold text-xs hover:bg-blue-700 transition-all flex items-center gap-1.5 border border-blue-700"
              >
                <i className="bi bi-file-earmark-pdf"></i>
                Upload Presensi PDF
              </button>
              <button
                onClick={() => safeNavigate('laporan')}
                className="px-4 py-2 rounded-xl bg-blue-800/80 text-white font-bold text-xs hover:bg-blue-700 transition-all flex items-center gap-1.5 border border-blue-700"
              >
                <i className="bi bi-printer"></i>
                Cetak Laporan
              </button>
            </div>
          </div>

          {/* Assignments Monitoring Table */}
          <div className="bg-white rounded-2xl border border-slate-200/90 shadow-sm overflow-hidden">
            <div className="p-4 border-b border-slate-200 bg-slate-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h4 className="text-sm font-black text-slate-900">Daftar Progres Penilaian Kinerja PPPK</h4>
                <p className="text-xs text-slate-500">Seluruh status penugasan penilai dan kelengkapan evaluasi semester ini</p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <i className="bi bi-search text-slate-400 text-xs absolute left-3 top-1/2 -translate-y-1/2"></i>
                  <input
                    type="text"
                    placeholder="Ketik Nama atau NIP..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="pl-8 pr-3 py-1.5 rounded-xl border border-slate-300 text-xs font-medium focus:outline-none focus:ring-2 focus:ring-blue-500 w-56"
                  />
                </div>

                <select
                  value={selectedUnit}
                  onChange={(e) => setSelectedUnit(e.target.value)}
                  className="px-3 py-1.5 rounded-xl border border-slate-300 text-xs font-bold text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  <option value="ALL">Semua Unit Kerja</option>
                  {unitList.map(u => (
                    <option key={u} value={u}>{u}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-100/80 text-slate-700 uppercase font-black tracking-wider text-[11px] border-b border-slate-200">
                    <th className="py-3 px-4 w-12 text-center">No</th>
                    <th className="py-3 px-4">Pegawai yang Dinilai</th>
                    <th className="py-3 px-4">Pejabat Penilai (60%)</th>
                    <th className="py-3 px-4">Rekan PNS (20%)</th>
                    <th className="py-3 px-4">Rekan PPPK (20%)</th>
                    <th className="py-3 px-4 text-center">Status</th>
                    <th className="py-3 px-4 text-center">Predikat</th>
                    <th className="py-3 px-4 text-center">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/70">
                  {filteredAssignments.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-8 text-center text-slate-400 font-medium">
                        Tidak ada data penugasan penilaian yang sesuai filter.
                      </td>
                    </tr>
                  ) : (
                    filteredAssignments.map((a, idx) => {
                      let evalDoc: any = { predikatKinerja: 'Baik' };
                      try {
                        evalDoc = calculateEvaluasiAkhir(a.id);
                      } catch {
                        evalDoc = { predikatKinerja: 'Sesuai Ekspektasi' };
                      }
                      return (
                        <tr key={a.id} className="hover:bg-slate-50/80 transition-colors">
                          <td className="py-3 px-4 text-center font-bold text-slate-500">{idx + 1}</td>
                          <td className="py-3 px-4">
                            <div className="font-bold text-slate-900">{a.pppkNama}</div>
                            <div className="text-[11px] text-slate-500 font-mono">NIP: {a.pppkNip}</div>
                            <div className="text-[11px] text-slate-500">{a.pppkJabatan}</div>
                          </td>
                          <td className="py-3 px-4">
                            <div className="font-bold text-blue-900">{a.pejabatPenilaiNama}</div>
                            <span className="inline-block px-1.5 py-0.5 rounded text-[10px] font-bold bg-blue-50 text-blue-700 border border-blue-200 mt-0.5">
                              {a.jenisPejabatPenilai === 'KETUA_TIM_KERJA' ? 'Ketua Tim Kerja' : 'Pejabat Manajerial'}
                            </span>
                          </td>
                          <td className="py-3 px-4">
                            {a.rekanPnsNama ? (
                              <div className="font-semibold text-slate-800">{a.rekanPnsNama}</div>
                            ) : (
                              <span className="text-slate-400 italic">Belum ditetapkan</span>
                            )}
                          </td>
                          <td className="py-3 px-4">
                            {a.rekanPppkNama ? (
                              <div className="font-semibold text-slate-800">{a.rekanPppkNama}</div>
                            ) : (
                              <span className="text-slate-400 italic">Belum ditetapkan</span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-center">
                            <span className={`px-2.5 py-1 rounded-full text-[11px] font-black tracking-wide ${
                              a.status === 'FINAL'
                                ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                                : a.status === 'DALAM_PENILAIAN'
                                ? 'bg-indigo-100 text-indigo-800 border border-indigo-300'
                                : a.status === 'MENUNGGU_VERIFIKASI'
                                ? 'bg-amber-100 text-amber-800 border border-amber-300'
                                : 'bg-slate-100 text-slate-700'
                            }`}>
                              {a.status === 'FINAL' ? 'FINAL' : (a.status || '-').replace(/_/g, ' ')}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-center font-black">
                            <span className={`px-2 py-0.5 rounded-lg text-xs ${
                              evalDoc.predikatKinerja === 'Sangat Baik'
                                ? 'bg-blue-100 text-blue-800'
                                : evalDoc.predikatKinerja === 'Baik'
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-amber-100 text-amber-800'
                            }`}>
                              {evalDoc.predikatKinerja}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-center">
                            <button
                              onClick={() => safeNavigate('hasil-penilaian', a.id)}
                              className="px-3 py-1.5 rounded-xl bg-blue-600 text-white font-bold hover:bg-blue-700 transition-all text-xs flex items-center gap-1 mx-auto shadow-sm"
                            >
                              <i className="bi bi-eye-fill"></i>
                              Detail
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 2. PEJABAT PENILAI VIEW: "PPPK YANG SAYA NILAI" */}
      {activeRole === 'PEJABAT_PENILAI' && (() => {
        const totalSubjek = myAssignedPppk.length;
        const butuhRekan = myAssignedPppk.filter(a => !a.rekanPnsId || !a.rekanPppkId).length;
        const sedangDinilai = myAssignedPppk.filter(a => a.status === 'DALAM_PENILAIAN' || a.status === 'DISETUJUI').length;
        const sudahFinal = myAssignedPppk.filter(a => a.status === 'FINAL').length;

        return (
          <div className="space-y-6">
            {/* Hero Header */}
            <div className="bg-gradient-to-r from-blue-900 via-slate-900 to-indigo-950 text-white p-6 rounded-2xl shadow-md flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-blue-500 text-white">
                    Dashboard Pejabat Penilai Kinerja
                  </span>
                  <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-white/10 text-blue-100 border border-white/15">
                    Unit Kerja: {activePegawai?.unitKerja || 'DJKI'}
                  </span>
                  <span className="text-xs text-blue-200 font-bold">Bobot Perilaku: 60% &bull; Hasil Kerja: 100%</span>
                </div>
                <h3 className="text-xl font-black mt-1.5">
                  Ruang Kerja Penilaian Bawahan PPPK
                </h3>
                <p className="text-xs text-slate-300 mt-0.5">
                  Pejabat Penilai: <strong className="text-white">{activePegawai?.nama || '-'}</strong> (NIP. {activePegawai?.nip || '-'}) &bull; {activePeriod?.name || 'Periode Aktif'}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => safeNavigate('penetapan-penilai')}
                  className="px-3.5 py-2 rounded-xl bg-white text-blue-950 font-black text-xs hover:bg-blue-50 transition-all flex items-center gap-1.5 shadow cursor-pointer"
                >
                  <i className="bi bi-people-fill"></i>
                  Tetapkan Rekan 360°
                </button>
                <button
                  type="button"
                  onClick={() => safeNavigate('finalisasi')}
                  className="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs transition-all flex items-center gap-1.5 border border-blue-400/40 cursor-pointer"
                >
                  <i className="bi bi-lock-fill"></i>
                  Panel Finalisasi
                </button>
              </div>
            </div>

            {/* 4 KPI Summary Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm flex items-center justify-between">
                <div>
                  <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">PPPK Terbimbing</p>
                  <h4 className="text-2xl font-black text-slate-900 mt-1">{totalSubjek}</h4>
                  <span className="text-[11px] text-slate-400">Pegawai pada periode ini</span>
                </div>
                <div className="w-11 h-11 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center text-xl">
                  <i className="bi bi-people-fill"></i>
                </div>
              </div>

              <div className="bg-white p-4 rounded-2xl border border-amber-200/80 shadow-sm flex items-center justify-between bg-amber-50/20">
                <div>
                  <p className="text-[11px] font-bold text-amber-700 uppercase tracking-wider">Perlu Rekan 360°</p>
                  <h4 className="text-2xl font-black text-amber-600 mt-1">{butuhRekan}</h4>
                  <span className="text-[11px] text-amber-700/80">Belum lengkap PNS + PPPK</span>
                </div>
                <div className="w-11 h-11 rounded-xl bg-amber-100 text-amber-600 flex items-center justify-center text-xl">
                  <i className="bi bi-person-plus-fill"></i>
                </div>
              </div>

              <div className="bg-white p-4 rounded-2xl border border-indigo-200/80 shadow-sm flex items-center justify-between bg-indigo-50/20">
                <div>
                  <p className="text-[11px] font-bold text-indigo-700 uppercase tracking-wider">Sedang Dinilai</p>
                  <h4 className="text-2xl font-black text-indigo-600 mt-1">{sedangDinilai}</h4>
                  <span className="text-[11px] text-indigo-700/80">Proses RHK & 28 Perilaku</span>
                </div>
                <div className="w-11 h-11 rounded-xl bg-indigo-100 text-indigo-600 flex items-center justify-center text-xl">
                  <i className="bi bi-pencil-square"></i>
                </div>
              </div>

              <div className="bg-white p-4 rounded-2xl border border-emerald-200/80 shadow-sm flex items-center justify-between bg-emerald-50/20">
                <div>
                  <p className="text-[11px] font-bold text-emerald-700 uppercase tracking-wider">Final & Terkunci</p>
                  <h4 className="text-2xl font-black text-emerald-600 mt-1">{sudahFinal}</h4>
                  <span className="text-[11px] text-emerald-700/80">Siap cetak laporan resmi</span>
                </div>
                <div className="w-11 h-11 rounded-xl bg-emerald-100 text-emerald-600 flex items-center justify-center text-xl">
                  <i className="bi bi-patch-check-fill"></i>
                </div>
              </div>
            </div>

            {/* Subordinates Evaluation Table */}
            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
              <div className="p-4 border-b border-slate-200 bg-slate-50 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div>
                  <h4 className="text-sm font-black text-slate-800">Daftar PPPK yang Saya Nilai (Bawahan Langsung)</h4>
                  <p className="text-xs text-slate-500">Hanya menampilkan bawahan PPPK Anda pada unit kerja terkait. Ketik Nama atau NIP untuk pencarian cepat.</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative">
                    <i className="bi bi-search text-slate-400 text-xs absolute left-3 top-1/2 -translate-y-1/2"></i>
                    <input
                      type="text"
                      placeholder="Ketik Nama atau NIP bawahan..."
                      value={subordinateSearch}
                      onChange={(e) => setSubordinateSearch(e.target.value)}
                      className="pl-8 pr-3 py-1.5 rounded-xl border border-slate-300 bg-white text-xs font-medium focus:outline-none focus:ring-2 focus:ring-blue-500 w-56"
                    />
                  </div>
                  <span className="text-xs font-bold text-blue-700 bg-blue-50 px-3 py-1.5 rounded-xl border border-blue-200">
                    {filteredMyAssignedPppk.length} / {totalSubjek} Bawahan
                  </span>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-100 text-slate-700 uppercase font-black tracking-wider text-[11px] border-b border-slate-200">
                      <th className="py-3 px-4 w-12 text-center">No</th>
                      <th className="py-3 px-4">Nama PPPK</th>
                      <th className="py-3 px-4">Jabatan & Unit</th>
                      <th className="py-3 px-4">Rekan PNS (20%)</th>
                      <th className="py-3 px-4">Rekan PPPK (20%)</th>
                      <th className="py-3 px-4 text-center">Skor Perilaku Saya</th>
                      <th className="py-3 px-4 text-center">Predikat</th>
                      <th className="py-3 px-4 text-center">Status</th>
                      <th className="py-3 px-4 text-center">Aksi Penilaian</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {filteredMyAssignedPppk.length === 0 ? (
                      <tr>
                        <td colSpan={9} className="py-10 px-4 text-center text-slate-500">
                          <div className="space-y-1.5">
                            <i className="bi bi-person-badge text-3xl text-slate-300 block"></i>
                            <div className="font-bold text-slate-700">
                              {subordinateSearch.trim()
                                ? `Tidak ditemukan bawahan dengan nama/NIP "${subordinateSearch}".`
                                : `Belum ada pegawai PPPK yang ditugaskan kepada ${activePegawai?.nama || 'Anda'} pada ${activePeriod?.name || 'periode ini'}.`}
                            </div>
                            <p className="text-[11px] text-slate-400">
                              {subordinateSearch.trim()
                                ? 'Periksa kembali ejaan nama atau digit NIP yang dimasukkan.'
                                : 'Pastikan Anda memilih periode aktif atau tambahkan bawahan PPPK dari unit kerja Anda melalui menu Penetapan Penilai.'}
                            </p>
                          </div>
                        </td>
                      </tr>
                    ) : (
                      filteredMyAssignedPppk.map((a, idx) => {
                        let myBehaviorDoc: any = null;
                        let evalPreview: any = null;
                        try {
                          myBehaviorDoc = getPenilaianPerilakuDoc(a.id, 'PEJABAT_PENILAI');
                          evalPreview = calculateEvaluasiAkhir(a.id);
                        } catch {
                          // ignore if incomplete
                        }

                        return (
                          <tr key={a.id} className="hover:bg-blue-50/40 transition-colors">
                            <td className="py-3 px-4 text-center font-bold text-slate-500">{idx + 1}</td>
                            <td className="py-3 px-4">
                              <div className="font-bold text-slate-900">{a.pppkNama}</div>
                              <div className="text-[11px] text-slate-500 font-mono">NIP: {a.pppkNip}</div>
                            </td>
                            <td className="py-3 px-4">
                              <div className="text-slate-800 font-medium">{a.pppkJabatan}</div>
                              <div className="text-[11px] text-slate-500">{a.pppkUnitKerja}</div>
                            </td>
                            <td className="py-3 px-4">
                              {a.rekanPnsNama ? (
                                <span className="font-semibold text-slate-800 flex items-center gap-1">
                                  <i className="bi bi-check-circle-fill text-emerald-500"></i>
                                  {a.rekanPnsNama}
                                </span>
                              ) : (
                                <button
                                  onClick={() => safeNavigate('penetapan-penilai', a.id)}
                                  className="text-[11px] font-bold text-amber-700 bg-amber-50 px-2 py-0.5 rounded border border-amber-200 hover:bg-amber-100 cursor-pointer"
                                >
                                  + Tetapkan Rekan PNS
                                </button>
                              )}
                            </td>
                            <td className="py-3 px-4">
                              {a.rekanPppkNama ? (
                                <span className="font-semibold text-slate-800 flex items-center gap-1">
                                  <i className="bi bi-check-circle-fill text-emerald-500"></i>
                                  {a.rekanPppkNama}
                                </span>
                              ) : (
                                <button
                                  onClick={() => safeNavigate('penetapan-penilai', a.id)}
                                  className="text-[11px] font-bold text-amber-700 bg-amber-50 px-2 py-0.5 rounded border border-amber-200 hover:bg-amber-100 cursor-pointer"
                                >
                                  + Tetapkan Rekan PPPK
                                </button>
                              )}
                            </td>
                            <td className="py-3 px-4 text-center font-mono font-bold text-slate-800">
                              {myBehaviorDoc?.rataRataScore
                                ? `${Number(myBehaviorDoc.rataRataScore).toFixed(2)} / 5.00`
                                : '-'}
                            </td>
                            <td className="py-3 px-4 text-center">
                              {evalPreview?.predikatKinerja ? (
                                <span className={`px-2 py-0.5 rounded-lg text-[11px] font-black ${
                                  evalPreview.predikatKinerja === 'Sangat Baik'
                                    ? 'bg-blue-100 text-blue-800'
                                    : evalPreview.predikatKinerja === 'Baik'
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : 'bg-amber-100 text-amber-800'
                                }`}>
                                  {evalPreview.predikatKinerja}
                                </span>
                              ) : (
                                <span className="text-slate-400">-</span>
                              )}
                            </td>
                            <td className="py-3 px-4 text-center">
                              <span className={`px-2.5 py-1 rounded-full text-[11px] font-bold ${
                                a.status === 'FINAL' ? 'bg-emerald-100 text-emerald-800' : 'bg-indigo-100 text-indigo-800'
                              }`}>
                                {(a.status || '-').replace(/_/g, ' ')}
                              </span>
                            </td>
                            <td className="py-3 px-4">
                              <div className="flex items-center justify-center gap-1.5 flex-wrap">
                                <button
                                  onClick={() => safeNavigate('penilaian-hasil-kerja', a.id)}
                                  className="px-2.5 py-1 rounded-lg bg-blue-50 text-blue-700 hover:bg-blue-100 font-bold text-[11px] border border-blue-200 cursor-pointer"
                                  title="Nilai Hasil Kerja (RHK)"
                                >
                                  <i className="bi bi-file-earmark-check mr-1"></i> RHK
                                </button>
                                <button
                                  onClick={() => safeNavigate('penilaian-perilaku', a.id)}
                                  className="px-2.5 py-1 rounded-lg bg-purple-50 text-purple-700 hover:bg-purple-100 font-bold text-[11px] border border-purple-200 cursor-pointer"
                                  title="Nilai 28 Butir Perilaku"
                                >
                                  <i className="bi bi-chat-square-quote mr-1"></i> Perilaku
                                </button>
                                <button
                                  onClick={() => safeNavigate('hasil-penilaian', a.id)}
                                  className="px-2.5 py-1 rounded-lg bg-slate-800 text-white hover:bg-slate-900 font-bold text-[11px] cursor-pointer"
                                  title="Lihat Evaluasi Lengkap"
                                >
                                  Hasil
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Unassigned PPPK within Pejabat Penilai's Unit Kerja */}
            {unitUnassignedPppk.length > 0 && (
              <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                <div className="p-4 border-b border-slate-200 bg-amber-50/60 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <h4 className="text-sm font-black text-slate-900 flex items-center gap-2">
                      <i className="bi bi-building text-amber-600"></i>
                      Pegawai PPPK di Unit Kerja Anda (Belum Ditugaskan)
                    </h4>
                    <p className="text-xs text-slate-600">
                      Menampilkan pegawai PPPK pada <strong>{activePegawai?.unitKerja}</strong> yang belum memiliki penugasan evaluasi di periode ini.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => safeNavigate('penetapan-penilai')}
                    className="px-3.5 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs cursor-pointer self-start sm:self-center"
                  >
                    + Tambah Penugasan Bawahan
                  </button>
                </div>
                <div className="divide-y divide-slate-100">
                  {unitUnassignedPppk.map(emp => (
                    <div key={emp.nip} className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 hover:bg-slate-50 text-xs">
                      <div>
                        <div className="font-bold text-slate-900">{emp.nama}</div>
                        <div className="text-[11px] font-mono text-slate-500">NIP: {emp.nip}</div>
                        <div className="text-[11px] text-slate-600">{emp.jabatan} &bull; {emp.unitKerja}</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => safeNavigate('penetapan-penilai')}
                        className="px-3 py-1.5 rounded-xl bg-indigo-50 text-indigo-700 hover:bg-indigo-100 border border-indigo-200 font-bold text-xs cursor-pointer self-start sm:self-center"
                      >
                        Tetapkan Sebagai Bawahan &rarr;
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        );
      })()}

      {/* 3. PPPK DINILAI VIEW: "STATUS EVALUASI KINERJA SAYA" */}
      {(activeRole === 'PPPK_DINILAI' || activeRole === 'PPPK') && (() => {
        const selfDocKey = mySelfAssignment?.id || `SELF::${activePeriod?.id || 'PERIOD-2026-I'}::${normalizeNipDigits(activePegawai?.nip)}`;
        const selfHkDoc = activePegawai ? getHasilKerjaDoc(selfDocKey) : undefined;
        const rhkCount = selfHkDoc?.items?.length || 0;
        const selfAtt = activePegawai
          ? getAbsensiDetailRows().find(r => isSameNip(r.nip, activePegawai.nip))
          : undefined;

        return (
          <div className="space-y-6">
            <div className="bg-gradient-to-r from-indigo-700 via-indigo-800 to-slate-900 text-white rounded-2xl p-6 shadow-md">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div>
                  <span className="px-2.5 py-1 rounded-full text-[10px] font-black uppercase tracking-wider bg-white/15 text-indigo-100 border border-white/25">
                    Portal Mandiri PPPK
                  </span>
                  <h3 className="text-xl font-black mt-2">{activePegawai?.nama || '-'}</h3>
                  <p className="text-xs text-indigo-100/90 mt-0.5">
                    NIP: {activePegawai?.nip || '-'} | {activePegawai?.jabatan || '-'}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    onClick={() => safeNavigate('penetapan-penilai')}
                    className="px-4 py-2 rounded-xl bg-amber-400 text-slate-950 font-black text-xs hover:bg-amber-300 transition-all flex items-center gap-1.5 shadow cursor-pointer"
                  >
                    <i className="bi bi-person-check-fill"></i>
                    {mySelfAssignment ? 'Lihat / Kelola Pejabat Penilai' : 'Pilih Pejabat Penilai'}
                  </button>
                  <button
                    onClick={() => safeNavigate('penilaian-hasil-kerja')}
                    className="px-4 py-2 rounded-xl bg-white text-indigo-950 font-black text-xs hover:bg-indigo-50 transition-all flex items-center gap-1.5 shadow cursor-pointer"
                  >
                    <i className="bi bi-pencil-square"></i>
                    Isi / Edit RHK & Bukti Dukung
                  </button>
                </div>
              </div>
            </div>

            {/* Prompt banner if evaluator has not been proposed/assigned yet */}
            {!mySelfAssignment && (
              <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-amber-900">
                <div className="flex items-start gap-3">
                  <i className="bi bi-exclamation-circle-fill text-amber-600 text-lg shrink-0 mt-0.5"></i>
                  <div>
                    <div className="font-black text-amber-950">Pejabat Penilai / Atasan Langsung Belum Ditetapkan</div>
                    <p className="mt-0.5 text-amber-800">
                      Anda belum memilih atau memiliki Pejabat Penilai Kinerja pada periode <strong>{activePeriod?.name || 'ini'}</strong>. Silakan ajukan Pejabat Penilai / Atasan Langsung Anda agar proses evaluasi kinerja dapat berjalan.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => safeNavigate('penetapan-penilai')}
                  className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-black text-xs shrink-0 cursor-pointer transition-colors"
                >
                  Pilih Pejabat Penilai &rarr;
                </button>
              </div>
            )}

            {/* Checklist Progress Tahapan Penilaian (Hanya Pejabat Penilai & RHK/Bukti Dukung) */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              
              {/* Step 1: Pejabat Penilai */}
              <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm space-y-2 flex flex-col justify-between">
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-black text-slate-500 uppercase">1. Pejabat Penilai</span>
                    <span className={`text-lg ${mySelfAssignment?.pejabatPenilaiNama ? 'text-emerald-500' : 'text-amber-500'}`}>
                      <i className={`bi ${mySelfAssignment?.pejabatPenilaiNama ? 'bi-check-circle-fill' : 'bi-hourglass-split'}`}></i>
                    </span>
                  </div>
                  <p className="text-xs font-bold text-slate-800">
                    {mySelfAssignment?.pejabatPenilaiNama || 'Belum Dipilih / Diusulkan'}
                  </p>
                  {mySelfAssignment?.atasanPejabatPenilaiNama && (
                    <p className="text-[11px] text-slate-500">
                      Atasan: {mySelfAssignment.atasanPejabatPenilaiNama}
                    </p>
                  )}
                  <span className={`inline-block text-[10px] px-2 py-0.5 rounded font-bold border ${
                    !mySelfAssignment
                      ? 'text-amber-700 bg-amber-50 border-amber-200'
                      : mySelfAssignment.status === 'DITOLAK'
                      ? 'text-rose-700 bg-rose-50 border-rose-200'
                      : mySelfAssignment.status === 'MENUNGGU_VERIFIKASI'
                      ? 'text-amber-700 bg-amber-50 border-amber-200'
                      : 'text-emerald-700 bg-emerald-50 border-emerald-200'
                  }`}>
                    {mySelfAssignment ? mySelfAssignment.status.replace(/_/g, ' ') : 'Belum Diusulkan'}
                  </span>
                </div>
                <button
                  onClick={() => safeNavigate('penetapan-penilai')}
                  className="text-[11px] font-bold text-indigo-600 hover:underline flex items-center gap-1 pt-1 cursor-pointer"
                >
                  {mySelfAssignment ? 'Lihat Detail Penilai' : 'Pilih Pejabat Penilai'} &rarr;
                </button>
              </div>

              {/* Step 2: RHK & Bukti Dukung */}
              <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm space-y-2 flex flex-col justify-between">
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-black text-slate-500 uppercase">2. RHK & Bukti Dukung</span>
                    <span className={`text-lg ${rhkCount > 0 ? 'text-blue-500' : 'text-slate-400'}`}>
                      <i className={`bi ${rhkCount > 0 ? 'bi-check-circle-fill' : 'bi-file-earmark-text'}`}></i>
                    </span>
                  </div>
                  <p className="text-xs font-bold text-slate-800">
                    {rhkCount > 0 ? `${rhkCount} Butir RHK Terinput` : 'Belum ada RHK terinput'}
                  </p>
                  <span className="inline-block text-[10px] text-slate-600 bg-slate-100 px-2 py-0.5 rounded font-semibold">
                    {selfAtt ? `Presensi: ${(selfAtt.nilaiKehadiran ?? selfAtt.skorAlfa ?? 5).toFixed(2)} / 5.00` : 'Presensi belum tersedia'}
                  </span>
                </div>
                <button
                  onClick={() => safeNavigate('penilaian-hasil-kerja')}
                  className="text-[11px] font-bold text-blue-600 hover:underline flex items-center gap-1 pt-1 cursor-pointer"
                >
                  Kelola RHK & Bukti &rarr;
                </button>
              </div>

            </div>
          </div>
        );
      })()}

      {/* 4. PNS PENILAI & 5. PPPK PENILAI VIEW */}
      {(activeRole === 'PNS_PENILAI' || activeRole === 'REKAN_PNS' || activeRole === 'PPPK_PENILAI' || activeRole === 'REKAN_PPPK') && (
        <div className="space-y-6">
          <div className="bg-white p-5 rounded-2xl border border-teal-200 shadow-sm bg-gradient-to-r from-teal-50/50 to-white">
            <div className="flex items-center gap-2">
              <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider text-white ${
                (activeRole === 'PNS_PENILAI' || activeRole === 'REKAN_PNS') ? 'bg-teal-600' : 'bg-purple-600'
              }`}>
                {(activeRole === 'PNS_PENILAI' || activeRole === 'REKAN_PNS') ? 'Rekan Kerja PNS (Bobot 20%)' : 'Rekan Kerja PPPK (Bobot 20%)'}
              </span>
              <span className="text-xs text-slate-500 font-bold">Penilaian Objektif & Rahasia</span>
            </div>
            <h3 className="text-lg font-black text-slate-900 mt-1">
              Tugas Penilaian Perilaku Rekan Kerja
            </h3>
            <p className="text-xs text-slate-600">
              Anda ditugaskan oleh Pejabat Penilai untuk memberikan penilaian terhadap 28 butir perilaku kerja berbasis Core Values BerAKHLAK.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {((activeRole === 'PNS_PENILAI' || activeRole === 'REKAN_PNS') ? myPnsTasks : myPppkPeerTasks).map(t => {
              let doc: any = null;
              try {
                const roleKey = (activeRole === 'PNS_PENILAI' || activeRole === 'REKAN_PNS') ? 'PNS_PENILAI' : 'PPPK_PENILAI';
                doc = getPenilaianPerilakuDoc(t.id, roleKey);
              } catch {
                doc = null;
              }
              const isSubmitted = doc?.status === 'SUBMITTED';

              return (
                <div key={t.id} className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm space-y-4 hover:border-blue-300 transition-all">
                  <div>
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-black uppercase tracking-wider text-slate-400">Pegawai Subjek</span>
                      <span className={`px-2 py-0.5 rounded text-[10px] font-black ${
                        isSubmitted ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
                      }`}>
                        {isSubmitted ? 'SELESAI DINILAI' : 'BELUM DIISI'}
                      </span>
                    </div>
                    <h4 className="text-base font-bold text-slate-900 mt-1">{t.pppkNama}</h4>
                    <p className="text-xs text-slate-500 font-mono">NIP: {t.pppkNip}</p>
                    <p className="text-xs text-slate-600 mt-1">{t.pppkJabatan}</p>
                  </div>

                  <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-xs">
                    <span className="text-slate-500">28 Soal BerAKHLAK</span>
                    <strong className="text-slate-800 font-mono">
                      {isSubmitted ? `Skor: ${Number(doc?.rataRataScore || 0).toFixed(2)} / 5.00` : 'Belum diisi'}
                    </strong>
                  </div>

                  <button
                    onClick={() => safeNavigate('penilaian-perilaku', t.id)}
                    className={`w-full py-2.5 rounded-xl font-black text-xs transition-all flex items-center justify-center gap-1.5 ${
                      isSubmitted
                        ? 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                        : (activeRole === 'PNS_PENILAI' || activeRole === 'REKAN_PNS')
                        ? 'bg-teal-600 text-white hover:bg-teal-700 shadow-md shadow-teal-900/20'
                        : 'bg-purple-600 text-white hover:bg-purple-700 shadow-md shadow-purple-900/20'
                    }`}
                  >
                    <i className="bi bi-pencil-fill"></i>
                    {isSubmitted ? 'Ubah / Review Jawaban' : 'Mulai Pengisian Penilaian'}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

    </div>
  );
};
