import React, { useState, useMemo } from 'react';
import {
  PPPKPenugasanPenilai,
  PPPKPenilaianHasilKerjaDoc,
  PPPKRhkItem,
  PPPKBuktiDukung,
  PPPKSkpDocumentInfo,
  Pegawai,
  EvaluationPeriod
} from '../../../types';
import { SimRole } from './RoleAndPeriodSelectorBar';
import {
  getHasilKerjaDoc,
  saveHasilKerjaDoc,
  getPenugasanPenilaiList,
  getMasterPeriods,
  isSameNip,
  normalizeNipDigits,
  isPejabatSubordinateAssignment
} from '../../../services/pppkPenilaianModuleService';
import {
  parseSkpDocumentFile,
  buildRhkItemsFromSkpCandidates,
  registerSkpBlobUrl,
  resolveBuktiUrl,
  ParsedSkpResult,
  ParsedSkpRhkCandidate
} from '../../../services/pppkSkpParserService';
import { SearchableAssignmentSelect } from './SearchablePegawaiSelect';

interface PPPKPenilaianHasilKerjaTabProps {
  activeRole: SimRole;
  activePegawai: Pegawai | null;
  selectedPeriod?: EvaluationPeriod | undefined;
  selectedPeriodId?: string;
  assignments?: PPPKPenugasanPenilai[];
  selectedAssignmentId?: string;
  preselectedAssignmentId?: string;
  onNavigateNext?: (penugasanId?: string) => void;
  onRefreshData?: () => void;
  onRefreshAll?: () => void;
  showToast?: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

export const PPPKPenilaianHasilKerjaTab: React.FC<PPPKPenilaianHasilKerjaTabProps> = ({
  activeRole,
  activePegawai,
  selectedPeriod,
  selectedPeriodId,
  assignments,
  selectedAssignmentId,
  preselectedAssignmentId,
  onNavigateNext,
  onRefreshData,
  onRefreshAll,
  showToast
}) => {
  const safeShowToast = (msg: string, type?: 'success' | 'error' | 'info') => {
    if (showToast) showToast(msg, type);
  };

  const safeRefresh = () => {
    if (onRefreshData) onRefreshData();
    if (onRefreshAll) onRefreshAll();
  };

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

  const periodAssignments = useMemo(() => {
    const list = effectiveAssignments || [];
    if (!effectivePeriod) return list;
    return list.filter(a => a && a.periodeId === effectivePeriod.id);
  }, [effectiveAssignments, effectivePeriod]);

  const isPppkRole = activeRole === 'PPPK_DINILAI' || activeRole === 'PPPK';
  const targetSelectedId = preselectedAssignmentId || selectedAssignmentId;

  const selectableAssignments = useMemo(() => {
    const list = periodAssignments || [];
    if (isPppkRole) {
      return activePegawai
        ? list.filter(a => a && (isSameNip(a.pppkDinilaiId, activePegawai.nip) || isSameNip(a.pppkNip, activePegawai.nip)))
        : [];
    }
    if (activeRole === 'PEJABAT_PENILAI') {
      return activePegawai
        ? list.filter(a => isPejabatSubordinateAssignment(a, activePegawai))
        : [];
    }
    return list;
  }, [periodAssignments, isPppkRole, activeRole, activePegawai]);

  // Find target assignment (STRICT: NEVER fall back to another employee for PPPK_DINILAI / PPPK)
  const defaultAssign = useMemo(() => {
    if (isPppkRole) {
      return selectableAssignments[0];
    }
    if (targetSelectedId) {
      return selectableAssignments.find(a => a && a.id === targetSelectedId) || selectableAssignments[0];
    }
    return selectableAssignments[0];
  }, [selectableAssignments, isPppkRole, targetSelectedId]);

  const [currentAssignId, setCurrentAssignId] = useState<string>(defaultAssign?.id || '');

  // Keep currentAssignId in sync when role, employee, period, or preselected assignment changes
  React.useEffect(() => {
    if (isPppkRole) {
      setCurrentAssignId(defaultAssign?.id || '');
      return;
    }
    if (targetSelectedId && selectableAssignments.some(a => a.id === targetSelectedId)) {
      setCurrentAssignId(targetSelectedId);
    } else if (!selectableAssignments.some(a => a.id === currentAssignId)) {
      setCurrentAssignId(defaultAssign?.id || '');
    }
  }, [defaultAssign?.id, targetSelectedId, isPppkRole, activePegawai?.nip, effectivePeriod?.id, selectableAssignments]);

  const activeAssignment = useMemo(() => {
    if (isPppkRole) return defaultAssign;
    return selectableAssignments.find(a => a && a.id === currentAssignId) || defaultAssign;
  }, [selectableAssignments, currentAssignId, defaultAssign, isPppkRole]);

  // Personal or assignment-scoped document key
  const effectiveDocKey = useMemo(() => {
    if (activeAssignment) return activeAssignment.id;
    if (isPppkRole && activePegawai) {
      return `SELF::${effectivePeriod?.id || 'PERIOD-2026-I'}::${normalizeNipDigits(activePegawai.nip)}`;
    }
    return '';
  }, [activeAssignment, isPppkRole, activePegawai, effectivePeriod?.id]);

  // Document state
  const [doc, setDoc] = useState<PPPKPenilaianHasilKerjaDoc | undefined>(() => {
    return effectiveDocKey ? getHasilKerjaDoc(effectiveDocKey) : undefined;
  });

  // Keep synced if effectiveDocKey changes
  React.useEffect(() => {
    if (effectiveDocKey) {
      setDoc(getHasilKerjaDoc(effectiveDocKey));
    } else {
      setDoc(undefined);
    }
  }, [effectiveDocKey]);

  // Check if finalized/locked
  const isLocked = activeAssignment?.status === 'FINAL';

  // State for Add RHK Row Modal
  const [isAddRhkOpen, setIsAddRhkOpen] = useState(false);
  const [newRhkText, setNewRhkText] = useState('');
  const [newAspek, setNewAspek] = useState('Kualitas');
  const [newIndikator, setNewIndikator] = useState('');
  const [newTarget, setNewTarget] = useState<number>(100);
  const [newSatuan, setNewSatuan] = useState('%');

  // State for SKP Document Upload & Auto-Sync RHK
  const [isParsingSkp, setIsParsingSkp] = useState(false);
  const [isSkpDragging, setIsSkpDragging] = useState(false);
  const [skpParseError, setSkpParseError] = useState<string>('');
  const [pendingSkpFileMeta, setPendingSkpFileMeta] = useState<{
    bukti: PPPKBuktiDukung;
    parsed: ParsedSkpResult | null;
  } | null>(null);
  const [skpCandidates, setSkpCandidates] = useState<ParsedSkpRhkCandidate[]>([]);

  const handleSkpFileSelected = async (file: File) => {
    if (!doc || isLocked) return;

    const ext = (file.name.split('.').pop() || '').toLowerCase();
    const valid = ['pdf', 'png', 'jpg', 'jpeg', 'webp'].includes(ext) || file.type === 'application/pdf' || file.type.startsWith('image/');
    if (!valid) {
      safeShowToast('Harap unggah dokumen SKP berformat PDF atau Gambar (PNG/JPG).', 'error');
      return;
    }

    const buktiId = `SKP-${Date.now()}`;
    const blobUrl = registerSkpBlobUrl(buktiId, file);
    const baseBukti: PPPKBuktiDukung = {
      id: buktiId,
      nama: file.name,
      url: blobUrl,
      ukuran: `${(file.size / (1024 * 1024)).toFixed(2)} MB`,
      tipe: ext.toUpperCase() || 'PDF',
      tanggalUpload: new Date().toLocaleDateString('id-ID'),
      uploader: activePegawai?.nama || 'PPPK'
    };

    setIsParsingSkp(true);
    setSkpParseError('');

    try {
      const parsed = await parseSkpDocumentFile(file);
      setPendingSkpFileMeta({ bukti: baseBukti, parsed });
      setSkpCandidates(parsed.items || []);
      if (parsed.items.length > 0) {
        safeShowToast(`Berhasil membaca ${parsed.items.length} butir RHK dari dokumen SKP "${file.name}".`, 'success');
      } else {
        safeShowToast('Dokumen SKP berhasil diunggah, namun tabel RHK tidak terbaca otomatis. Anda tetap dapat melampirkan SKP sebagai bukti kerja.', 'info');
      }
    } catch (err: any) {
      const msg = err?.message || 'Gagal membaca isi tabel RHK pada dokumen SKP.';
      setSkpParseError(msg);
      setPendingSkpFileMeta({ bukti: baseBukti, parsed: null });
      setSkpCandidates([]);
      safeShowToast(msg, 'info');
    } finally {
      setIsParsingSkp(false);
    }
  };

  const applySkpDocumentAndRhk = (mode: 'REPLACE_RHK' | 'APPEND_RHK' | 'ATTACH_ONLY') => {
    if (!doc || !pendingSkpFileMeta) return;
    const { bukti, parsed } = pendingSkpFileMeta;

    const skpDocInfo: PPPKSkpDocumentInfo = {
      ...bukti,
      sumberEkstraksi: parsed?.sumberEkstraksi || 'MANUAL',
      extractedCount: skpCandidates.filter((c) => c.selected).length
    };

    let nextItems: PPPKRhkItem[] = [];

    if (mode === 'REPLACE_RHK') {
      nextItems = buildRhkItemsFromSkpCandidates(skpCandidates, bukti);
      if (nextItems.length === 0) {
        safeShowToast('Pilih minimal 1 butir RHK untuk diterapkan.', 'error');
        return;
      }
    } else if (mode === 'APPEND_RHK') {
      const appended = buildRhkItemsFromSkpCandidates(skpCandidates, bukti);
      if (appended.length === 0) {
        safeShowToast('Pilih minimal 1 butir RHK untuk ditambahkan.', 'error');
        return;
      }
      nextItems = [...(doc.items || []), ...appended].map((it, idx) => ({
        ...it,
        no: idx + 1,
        buktiDukung: [{ ...bukti, id: `${bukti.id}-${idx + 1}` }]
      }));
    } else {
      // ATTACH_ONLY: enforce single uploaded SKP document as the sole bukti dukung across all RHK rows
      nextItems = (doc.items || []).map((it, idx) => ({
        ...it,
        buktiDukung: [{ ...bukti, id: `${bukti.id}-${idx + 1}` }]
      }));
    }

    const updatedDoc: PPPKPenilaianHasilKerjaDoc = {
      ...doc,
      skpDocument: skpDocInfo,
      items: nextItems
    };

    saveHasilKerjaDoc(updatedDoc, activePegawai?.nip || 'user', activePegawai?.nama || 'User');
    setDoc(updatedDoc);
    setPendingSkpFileMeta(null);
    setSkpCandidates([]);
    setSkpParseError('');
    safeRefresh();

    safeShowToast(
      mode === 'ATTACH_ONLY'
        ? 'Dokumen SKP berhasil ditetapkan sebagai satu-satunya bukti dukung.'
        : `Daftar RHK berhasil disesuaikan mengikuti SKP (${nextItems.length} butir RHK aktif)!`,
      'success'
    );
  };

  const handleRemoveSkpDocument = () => {
    if (!doc || isLocked || !doc.skpDocument) return;
    if (!window.confirm('Hapus dokumen SKP yang diunggah sebagai bukti dukung?')) return;

    const updatedItems = (doc.items || []).map((it) => ({
      ...it,
      buktiDukung: []
    }));

    const updatedDoc: PPPKPenilaianHasilKerjaDoc = {
      ...doc,
      skpDocument: undefined,
      items: updatedItems
    };

    saveHasilKerjaDoc(updatedDoc, activePegawai?.nip || 'user', activePegawai?.nama || 'User');
    setDoc(updatedDoc);
    safeRefresh();
    safeShowToast('Dokumen SKP dihapus dari bukti dukung.', 'info');
  };

  // Handle Add RHK
  const handleAddRhk = (e: React.FormEvent) => {
    e.preventDefault();
    if (!doc) return;
    if (!newRhkText.trim()) {
      safeShowToast('Deskripsi Rencana Hasil Kerja wajib diisi.', 'error');
      return;
    }

    const linkedSkpBukti: PPPKBuktiDukung[] = doc.skpDocument
      ? [{
          id: `${doc.skpDocument.id}-${(doc.items || []).length + 1}`,
          nama: doc.skpDocument.nama,
          url: doc.skpDocument.url,
          ukuran: doc.skpDocument.ukuran,
          tipe: doc.skpDocument.tipe,
          tanggalUpload: doc.skpDocument.tanggalUpload,
          uploader: doc.skpDocument.uploader
        }]
      : [];

    const newItem: PPPKRhkItem = {
      id: `RHK-${Date.now()}`,
      no: (doc.items || []).length + 1,
      rencanaHasilKerja: newRhkText,
      aspek: newAspek || 'Kualitas',
      indikatorKinerja: newIndikator.trim() || undefined,
      target: Number(newTarget),
      satuan: newSatuan,
      realisasi: Number(newTarget),
      satuanRealisasi: newSatuan,
      buktiDukung: linkedSkpBukti,
      ratingOtomatis: 'SESUAI EKSPEKTASI',
      umpanBalikPenilai: ''
    };

    const updatedDoc: PPPKPenilaianHasilKerjaDoc = {
      ...doc,
      items: [...(doc.items || []), newItem]
    };

    saveHasilKerjaDoc(updatedDoc, activePegawai?.nip || 'user', activePegawai?.nama || 'User');
    setDoc(updatedDoc);
    setIsAddRhkOpen(false);
    setNewRhkText('');
    setNewIndikator('');
    safeRefresh();
    safeShowToast('Rencana Hasil Kerja baru berhasil ditambahkan.', 'success');
  };

  // Handle Delete RHK
  const handleDeleteRhk = (id: string) => {
    if (!doc || isLocked) return;
    if (!window.confirm('Hapus butir Rencana Hasil Kerja ini?')) return;

    const filtered = (doc.items || []).filter(i => i.id !== id).map((item, idx) => ({ ...item, no: idx + 1 }));
    const updatedDoc = { ...doc, items: filtered };
    saveHasilKerjaDoc(updatedDoc, activePegawai?.nip || 'user', activePegawai?.nama || 'User');
    setDoc(updatedDoc);
    safeRefresh();
    safeShowToast('Butir RHK berhasil dihapus.', 'info');
  };

  // Handle Target or Realisasi Change
  const handleItemChange = (id: string, field: keyof PPPKRhkItem, value: any) => {
    if (!doc || isLocked) return;
    const updatedItems = (doc.items || []).map(item => {
      if (item.id === id) {
        return { ...item, [field]: value };
      }
      return item;
    });

    const updatedDoc = { ...doc, items: updatedItems };
    setDoc(updatedDoc);
  };

  // Save All Changes
  const handleSaveDoc = () => {
    if (!doc) return;
    saveHasilKerjaDoc(doc, activePegawai?.nip || 'user', activePegawai?.nama || 'User');
    safeRefresh();
    safeShowToast('Seluruh data Penilaian Hasil Kerja berhasil disimpan dan dirating.', 'success');
  };

  return (
    <div className="space-y-6 animate-fade-in">
      
      {/* Top Header */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-cyan-600 text-white">
              Submenu 3
            </span>
            <span className="text-xs text-slate-500 font-bold">Rencana Hasil Kerja (RHK) & Penilaian Capaian</span>
          </div>
          <h3 className="text-lg font-black text-slate-900 mt-1">
            Penilaian Hasil Kerja PPPK
          </h3>
          <p className="text-xs text-slate-600">
            Subjek: <strong className="text-slate-900">{activeAssignment?.pppkNama || activePegawai?.nama || '-'}</strong> (NIP. {activeAssignment?.pppkNip || activePegawai?.nip || '-'}) | Unit: <strong className="text-slate-800">{activeAssignment?.pppkUnitKerja || activePegawai?.unitKerja || 'DJKI'}</strong> | Pejabat Penilai: <strong className="text-blue-900">{activeAssignment?.pejabatPenilaiNama || 'Belum Ditetapkan'}</strong>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Subjek Selector (Ketik Nama / NIP) for Admin/Pejabat */}
          {(activeRole === 'ADMIN' || activeRole === 'PEJABAT_PENILAI') && selectableAssignments.length > 0 && (
            <SearchableAssignmentSelect
              assignments={selectableAssignments}
              value={currentAssignId}
              onChange={(id) => setCurrentAssignId(id)}
              placeholder="-- Pilih Subjek PPPK --"
              searchPlaceholder="Ketik Nama atau NIP PPPK..."
            />
          )}

          {!isLocked && doc && (
            <>
              <button
                type="button"
                onClick={() => setIsAddRhkOpen(true)}
                className="px-3.5 py-2 rounded-xl bg-cyan-50 text-cyan-800 hover:bg-cyan-100 font-bold text-xs border border-cyan-200 transition-all flex items-center gap-1.5 cursor-pointer"
              >
                <i className="bi bi-plus-circle-fill text-cyan-600"></i>
                Tambah RHK
              </button>
              <button
                type="button"
                onClick={handleSaveDoc}
                className="px-4 py-2 rounded-xl bg-cyan-600 text-white hover:bg-cyan-700 font-black text-xs transition-all shadow-md shadow-cyan-900/20 flex items-center gap-1.5 cursor-pointer"
              >
                <i className="bi bi-save-fill"></i>
                Simpan & Hitung Rating
              </button>
            </>
          )}
        </div>
      </div>

      {/* Info alert when PPPK hasn't proposed/received an evaluator yet for this period */}
      {isPppkRole && !activeAssignment && (
        <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 flex items-start gap-3 text-xs text-amber-900">
          <i className="bi bi-info-circle-fill text-amber-600 text-lg shrink-0 mt-0.5"></i>
          <div>
            <div className="font-black text-amber-950">Pejabat Penilai / Atasan Langsung Belum Ditetapkan</div>
            <p className="mt-0.5 text-amber-800">
              Anda tetap dapat menyusun butir Rencana Hasil Kerja (RHK) & mengunggah bukti dukung pribadi Anda di bawah ini. Silakan buka menu <strong>Pejabat Penilai & Atasan</strong> di sidebar untuk memilih/mengusulkan atasan langsung Anda.
            </p>
          </div>
        </div>
      )}

      {/* Unified SKP Document Upload & Auto-RHK Sync Card */}
      {doc && (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            if (!isLocked && !isParsingSkp) setIsSkpDragging(true);
          }}
          onDragLeave={(e) => {
            e.preventDefault();
            setIsSkpDragging(false);
          }}
          onDrop={(e) => {
            e.preventDefault();
            setIsSkpDragging(false);
            if (!isLocked && !isParsingSkp && e.dataTransfer.files?.[0]) {
              handleSkpFileSelected(e.dataTransfer.files[0]);
            }
          }}
          className={`bg-white rounded-2xl border-2 transition-all p-5 shadow-sm space-y-4 ${
            isSkpDragging
              ? 'border-cyan-500 bg-cyan-50/70 ring-4 ring-cyan-200'
              : 'border-slate-200'
          }`}
        >
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="flex items-start gap-3.5">
              <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-cyan-600 to-blue-700 text-white flex items-center justify-center text-xl shadow-md shrink-0">
                <i className="bi bi-file-earmark-richtext-fill"></i>
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h4 className="text-sm font-black text-slate-900">
                    Bukti Dukung Tunggal: Dokumen SKP yang Dinilai
                  </h4>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-cyan-100 text-cyan-800 border border-cyan-200">
                    Ambil RHK Saja &bull; 1 Bukti SKP
                  </span>
                </div>
                <p className="text-xs text-slate-600 mt-1 max-w-2xl leading-relaxed">
                  Bukti dukung cukup mengunggah <strong>1 berkas Dokumen SKP (PDF atau Gambar)</strong> yang dinilai. Sistem hanya mengambil butir <strong>Rencana Hasil Kerja (RHK)</strong> dari SKP tanpa mengambil nama pejabat penilai dari dokumen.
                </p>
              </div>
            </div>

            {!isLocked && (
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <label
                  className={`cursor-pointer px-4 py-2.5 rounded-xl font-black text-xs transition-all shadow-md flex items-center gap-2 ${
                    isParsingSkp
                      ? 'bg-slate-400 text-white cursor-not-allowed'
                      : 'bg-slate-900 hover:bg-black text-white shadow-slate-900/20'
                  }`}
                >
                  {isParsingSkp ? (
                    <>
                      <span className="inline-block w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin"></span>
                      <span>Membaca RHK SKP...</span>
                    </>
                  ) : (
                    <>
                      <i className="bi bi-cloud-arrow-up-fill text-cyan-400 text-sm"></i>
                      <span>{doc.skpDocument ? 'Ganti Dokumen SKP' : 'Upload SKP & Tarik RHK'}</span>
                    </>
                  )}
                  <input
                    type="file"
                    accept=".pdf,.png,.jpg,.jpeg,.webp,application/pdf,image/*"
                    className="hidden"
                    disabled={isParsingSkp}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) handleSkpFileSelected(f);
                      e.target.value = '';
                    }}
                  />
                </label>
              </div>
            )}
          </div>

          {doc.skpDocument && (
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-rose-100 text-rose-600 flex items-center justify-center shrink-0">
                  <i className="bi bi-file-earmark-pdf-fill text-lg"></i>
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-black text-slate-900 truncate">{doc.skpDocument.nama}</span>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200">
                      1 Bukti Dukung SKP Aktif ({doc.items.length} RHK)
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5 flex flex-wrap items-center gap-2">
                    <span>Diunggah: {doc.skpDocument.tanggalUpload}</span>
                    {doc.skpDocument.ukuran && <span>&bull; {doc.skpDocument.ukuran}</span>}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {resolveBuktiUrl(doc.skpDocument.id, doc.skpDocument.url) && (
                  <a
                    href={resolveBuktiUrl(doc.skpDocument.id, doc.skpDocument.url)}
                    target="_blank"
                    rel="noreferrer"
                    className="px-3 py-1.5 rounded-lg bg-white hover:bg-blue-50 text-blue-700 border border-blue-200 text-xs font-bold flex items-center gap-1.5"
                  >
                    <i className="bi bi-eye-fill"></i>
                    Lihat / Unduh SKP
                  </a>
                )}
                {!isLocked && (
                  <button
                    type="button"
                    onClick={handleRemoveSkpDocument}
                    className="px-2.5 py-1.5 rounded-lg bg-white hover:bg-rose-50 text-rose-600 border border-rose-200 text-xs font-bold flex items-center gap-1"
                    title="Hapus Dokumen SKP"
                  >
                    <i className="bi bi-trash"></i>
                    Hapus
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Summary Rating Banner */}
      {doc && (
        <div className="bg-slate-900 text-white p-5 rounded-2xl border border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <span className="text-[11px] font-mono text-cyan-400 uppercase tracking-widest">Rangkuman Capaian Hasil Kerja</span>
            <div className="flex items-center gap-3 mt-1">
              <h4 className="text-xl font-black">{doc.ratingHasilKerjaFinal}</h4>
              <span className={`px-2.5 py-0.5 rounded-full text-xs font-black ${
                doc.ratingHasilKerjaFinal === 'DIATAS EKSPEKTASI'
                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                  : doc.ratingHasilKerjaFinal === 'SESUAI EKSPEKTASI'
                  ? 'bg-blue-500/20 text-blue-300 border border-blue-500/30'
                  : 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
              }`}>
                {doc.items.length} Butir Rencana Kerja
              </span>
            </div>
          </div>
          <div className="text-xs text-slate-400 max-w-sm">
            Rating ditentukan secara deterministik berdasarkan komparasi Realisasi terhadap Target sesuai dokumen SKP yang diunggah, serta pertimbangan pejabat penilai.
          </div>
        </div>
      )}

      {/* RHK Table */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="p-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
          <h4 className="text-sm font-black text-slate-800">
            Daftar Rencana Hasil Kerja, Target, Realisasi & Bukti Dukung
          </h4>
          <span className="text-xs text-slate-500">KemenPANRB No. 6 Tahun 2022</span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-100 text-slate-700 uppercase font-black text-[11px] border-b border-slate-200">
                <th className="py-3 px-3 w-10 text-center">No</th>
                <th className="py-3 px-4 min-w-[240px]">Rencana Hasil Kerja (RHK)</th>
                <th className="py-3 px-3 w-28 text-center">Target</th>
                <th className="py-3 px-3 w-28 text-center">Realisasi</th>
                <th className="py-3 px-4 min-w-[200px]">Bukti Dukung</th>
                <th className="py-3 px-3 text-center">Rating Otomatis</th>
                {(activeRole === 'PEJABAT_PENILAI' || activeRole === 'ADMIN') && (
                  <th className="py-3 px-4 min-w-[180px]">Umpan Balik Penilai</th>
                )}
                {!isLocked && <th className="py-3 px-3 text-center w-12">Hapus</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {(!doc || doc.items.length === 0) ? (
                <tr>
                  <td colSpan={8} className="py-10 px-4 text-center text-slate-500">
                    <div className="space-y-2">
                      <i className="bi bi-journal-plus text-3xl text-slate-300 block"></i>
                      <div className="font-bold text-slate-700">
                        {doc
                          ? `Belum ada butir Rencana Hasil Kerja (RHK) untuk ${activeAssignment?.pppkNama || activePegawai?.nama || 'pegawai ini'}.`
                          : 'Belum ada penugasan pegawai PPPK pada periode ini.'}
                      </div>
                      {!isLocked && doc && (
                        <button
                          type="button"
                          onClick={() => setIsAddRhkOpen(true)}
                          className="mt-1 inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-700 text-white font-bold text-xs cursor-pointer"
                        >
                          <i className="bi bi-plus-circle"></i>
                          Tambah RHK Pertama
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ) : (
                doc.items.map(item => (
                <tr key={item.id} className="hover:bg-slate-50">
                  <td className="py-3 px-3 text-center font-bold text-slate-500">{item.no}</td>
                  
                  {/* RHK Text */}
                  <td className="py-3 px-4 space-y-1.5">
                    {item.rhkAtasan && (
                      <div className="text-[10px] text-slate-500 bg-slate-100/80 px-2 py-1 rounded-md border border-slate-200/70">
                        <span className="font-bold text-slate-600">Intervensi Pimpinan:</span> {item.rhkAtasan}
                      </div>
                    )}
                    {!isLocked ? (
                      <textarea
                        value={item.rencanaHasilKerja}
                        onChange={(e) => handleItemChange(item.id, 'rencanaHasilKerja', e.target.value)}
                        rows={2}
                        className="w-full p-1.5 rounded-lg border border-slate-300 text-xs focus:ring-1 focus:ring-cyan-500"
                      />
                    ) : (
                      <div className="font-semibold text-slate-900 leading-relaxed">
                        {item.rencanaHasilKerja}
                      </div>
                    )}
                    {(item.aspek || item.indikatorKinerja) && (
                      <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-slate-600">
                        {item.aspek && (
                          <span className="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 font-bold border border-indigo-100">
                            {item.aspek}
                          </span>
                        )}
                        {item.indikatorKinerja && (
                          <span className="text-slate-600">
                            Indikator: <strong className="text-slate-800">{item.indikatorKinerja}</strong>
                          </span>
                        )}
                      </div>
                    )}
                  </td>

                  {/* Target */}
                  <td className="py-3 px-3 text-center">
                    {!isLocked ? (
                      <div className="space-y-1">
                        <input
                          type="number"
                          value={item.target}
                          onChange={(e) => handleItemChange(item.id, 'target', Number(e.target.value))}
                          className="w-16 px-2 py-1 text-center font-bold rounded border border-slate-300 text-xs"
                        />
                        <div className="text-[10px] text-slate-500">{item.satuan}</div>
                      </div>
                    ) : (
                      <div>
                        <div className="font-black text-slate-900">{item.targetTeks || item.target}</div>
                        {!item.targetTeks && <div className="text-[10px] text-slate-500">{item.satuan}</div>}
                      </div>
                    )}
                  </td>

                  {/* Realisasi */}
                  <td className="py-3 px-3 text-center">
                    {!isLocked ? (
                      <div className="space-y-1">
                        <input
                          type="number"
                          value={item.realisasi}
                          onChange={(e) => handleItemChange(item.id, 'realisasi', Number(e.target.value))}
                          className="w-16 px-2 py-1 text-center font-bold rounded border border-slate-300 text-xs text-blue-600"
                        />
                        <div className="text-[10px] text-slate-500">{item.satuanRealisasi || item.satuan}</div>
                      </div>
                    ) : (
                      <div>
                        <div className="font-black text-blue-700">{item.realisasiTeks || item.realisasi}</div>
                        {!item.realisasiTeks && <div className="text-[10px] text-slate-500">{item.satuanRealisasi || item.satuan}</div>}
                      </div>
                    )}
                  </td>

                  {/* Bukti Dukung (Hanya 1 Dokumen SKP Utama) */}
                  <td className="py-3 px-4">
                    {doc.skpDocument ? (
                      <div className="flex items-center justify-between gap-2 p-2 rounded-lg bg-cyan-50/80 border border-cyan-200 text-[11px]">
                        <div className="flex items-center gap-1.5 truncate max-w-[160px]">
                          <i className="bi bi-file-earmark-check-fill text-cyan-700 shrink-0"></i>
                          <span className="truncate font-bold text-slate-800" title={doc.skpDocument.nama}>
                            SKP: {doc.skpDocument.nama}
                          </span>
                        </div>
                        {resolveBuktiUrl(doc.skpDocument.id, doc.skpDocument.url) && (
                          <a
                            href={resolveBuktiUrl(doc.skpDocument.id, doc.skpDocument.url)}
                            target="_blank"
                            rel="noreferrer"
                            className="text-blue-600 hover:text-blue-800 p-0.5 shrink-0"
                            title="Lihat / Unduh Dokumen SKP"
                          >
                            <i className="bi bi-eye-fill"></i>
                          </a>
                        )}
                      </div>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 text-slate-500 border border-slate-200 text-[10px] font-bold">
                        <i className="bi bi-file-earmark-x"></i>
                        Belum Upload SKP
                      </span>
                    )}
                  </td>

                  {/* Rating Otomatis */}
                  <td className="py-3 px-3 text-center">
                    <span className={`px-2 py-0.5 rounded-lg text-[10px] font-black ${
                      item.realisasi > item.target
                        ? 'bg-emerald-100 text-emerald-800'
                        : item.realisasi === item.target
                        ? 'bg-blue-100 text-blue-800'
                        : 'bg-rose-100 text-rose-800'
                    }`}>
                      {item.realisasi > item.target
                        ? 'DIATAS EKSPEKTASI'
                        : item.realisasi === item.target
                        ? 'SESUAI EKSPEKTASI'
                        : 'DIBAWAH EKSPEKTASI'}
                    </span>
                  </td>

                  {/* Umpan Balik Penilai */}
                  {(activeRole === 'PEJABAT_PENILAI' || activeRole === 'ADMIN') && (
                    <td className="py-3 px-4">
                      {!isLocked ? (
                        <input
                          type="text"
                          value={item.umpanBalikPenilai || ''}
                          onChange={(e) => handleItemChange(item.id, 'umpanBalikPenilai', e.target.value)}
                          placeholder="Catatan pimpinan..."
                          className="w-full px-2 py-1 rounded border border-slate-300 text-xs focus:ring-1 focus:ring-cyan-500"
                        />
                      ) : (
                        <div className="text-slate-600 italic">{item.umpanBalikPenilai || '-'}</div>
                      )}
                    </td>
                  )}

                  {!isLocked && (
                    <td className="py-3 px-3 text-center">
                      <button
                        type="button"
                        onClick={() => handleDeleteRhk(item.id)}
                        className="text-slate-400 hover:text-rose-600 p-1"
                        title="Hapus Baris"
                      >
                        <i className="bi bi-trash"></i>
                      </button>
                    </td>
                  )}
                </tr>
              ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add RHK Modal */}
      {isAddRhkOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-fade-in">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-2xl space-y-4 border border-slate-200">
            <h4 className="text-sm font-black text-slate-900 flex items-center gap-2">
              <i className="bi bi-plus-circle-fill text-cyan-600"></i>
              Tambah Butir Rencana Hasil Kerja (RHK)
            </h4>
            <form onSubmit={handleAddRhk} className="space-y-4">
              <div className="space-y-1">
                <label className="text-xs font-bold text-slate-700">Rencana Hasil Kerja:</label>
                <textarea
                  value={newRhkText}
                  onChange={(e) => setNewRhkText(e.target.value)}
                  placeholder="Contoh: Terlaksananya pelayanan administrasi kepegawaian di lingkungan DJKI"
                  rows={3}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs focus:ring-2 focus:ring-cyan-500 focus:outline-none"
                  required
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-700">Aspek:</label>
                  <select
                    value={newAspek}
                    onChange={(e) => setNewAspek(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold focus:ring-2 focus:ring-cyan-500"
                  >
                    <option value="Kualitas">Kualitas</option>
                    <option value="Kuantitas">Kuantitas</option>
                    <option value="Waktu">Waktu</option>
                    <option value="Biaya">Biaya</option>
                  </select>
                </div>
                <div className="space-y-1 sm:col-span-2">
                  <label className="text-xs font-bold text-slate-700">Indikator Kinerja Individu (Opsional):</label>
                  <input
                    type="text"
                    value={newIndikator}
                    onChange={(e) => setNewIndikator(e.target.value)}
                    placeholder="Contoh: Persentase layanan administrasi diselesaikan"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs focus:ring-2 focus:ring-cyan-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-700">Target:</label>
                  <input
                    type="number"
                    value={newTarget}
                    onChange={(e) => setNewTarget(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold focus:ring-2 focus:ring-cyan-500"
                    required
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-700">Satuan:</label>
                  <input
                    type="text"
                    value={newSatuan}
                    onChange={(e) => setNewSatuan(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold focus:ring-2 focus:ring-cyan-500"
                    required
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsAddRhkOpen(false)}
                  className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl text-xs font-black text-white bg-cyan-600 hover:bg-cyan-700"
                >
                  Simpan Butir RHK
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* SKP Extracted RHK Preview & Confirmation Modal */}
      {pendingSkpFileMeta && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/70 backdrop-blur-sm animate-fade-in">
          <div className="bg-white rounded-3xl max-w-4xl w-full max-h-[90vh] flex flex-col shadow-2xl border border-slate-200 overflow-hidden">
            <div className="p-5 bg-slate-900 text-white flex items-center justify-between gap-4">
              <div>
                <span className="text-[10px] font-mono uppercase tracking-widest text-cyan-400">
                  Pratinjau Hasil Pembacaan Dokumen SKP
                </span>
                <h4 className="text-base font-black mt-0.5 flex items-center gap-2">
                  <i className="bi bi-file-earmark-check-fill text-cyan-400"></i>
                  <span>{pendingSkpFileMeta.bukti.nama}</span>
                </h4>
              </div>
              <button
                type="button"
                onClick={() => {
                  setPendingSkpFileMeta(null);
                  setSkpCandidates([]);
                  setSkpParseError('');
                }}
                className="w-8 h-8 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center justify-center"
              >
                <i className="bi bi-x-lg"></i>
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4 flex-1">
              {skpParseError && (
                <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-start gap-2.5">
                  <i className="bi bi-exclamation-triangle-fill text-amber-600 text-base shrink-0 mt-0.5"></i>
                  <div>
                    <div className="font-black">Catatan Pembacaan Otomatis SKP</div>
                    <p className="mt-0.5 text-amber-800">{skpParseError}</p>
                    <p className="mt-1 text-[11px] text-amber-700">
                      Anda tetap dapat mengklik <strong>"Lampirkan SKP Saja"</strong> untuk menyimpan berkas SKP ini sebagai bukti kerja resmi.
                    </p>
                  </div>
                </div>
              )}

              <div className="bg-cyan-50 border border-cyan-200 rounded-2xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-cyan-950">
                <div className="flex items-center gap-2.5">
                  <i className="bi bi-list-check text-cyan-700 text-lg shrink-0"></i>
                  <div>
                    <div className="font-black">
                      {skpCandidates.length > 0
                        ? `Ditemukan ${skpCandidates.length} Butir RHK dari Dokumen SKP`
                        : 'Dokumen SKP Siap Dilampirkan'}
                    </div>
                    <p className="text-[11px] text-cyan-800">
                      Hanya butir RHK yang diambil dari dokumen SKP. Nama Pejabat Penilai tetap mengikuti penetapan aplikasi, dan bukti dukung hanya 1 dokumen SKP ini.
                    </p>
                  </div>
                </div>
              </div>

              {skpCandidates.length > 0 && (
                <div className="border border-slate-200 rounded-2xl overflow-hidden">
                  <div className="p-3 bg-slate-100 border-b border-slate-200 flex items-center justify-between text-xs">
                    <span className="font-black text-slate-800">
                      Butir RHK Hasil Ekstraksi SKP ({skpCandidates.filter(c => c.selected).length} dipilih)
                    </span>
                    <span className="text-[11px] text-slate-500">Centang / sesuaikan target &amp; realisasi sebelum diterapkan</span>
                  </div>
                  <div className="divide-y divide-slate-200 max-h-72 overflow-y-auto">
                    {skpCandidates.map((cand, idx) => (
                      <div key={cand.id} className="p-3.5 hover:bg-slate-50 flex items-start gap-3 text-xs">
                        <input
                          type="checkbox"
                          checked={cand.selected}
                          onChange={(e) => {
                            const checked = e.target.checked;
                            setSkpCandidates(prev => prev.map(p => p.id === cand.id ? { ...p, selected: checked } : p));
                          }}
                          className="mt-1 w-4 h-4 text-cyan-600 rounded"
                        />
                        <div className="flex-1 min-w-0 space-y-1.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-black text-slate-500">#{idx + 1}</span>
                            {cand.aspek && (
                              <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 font-bold text-[10px] border border-indigo-100">
                                {cand.aspek}
                              </span>
                            )}
                            {cand.rhkAtasan && (
                              <span className="text-[10px] text-slate-500 truncate max-w-md">
                                Intervensi: {cand.rhkAtasan}
                              </span>
                            )}
                          </div>
                          <input
                            type="text"
                            value={cand.rencanaHasilKerja}
                            onChange={(e) => setSkpCandidates(prev => prev.map(p => p.id === cand.id ? { ...p, rencanaHasilKerja: e.target.value } : p))}
                            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 font-semibold text-slate-900 text-xs"
                          />
                          {cand.indikatorKinerja && (
                            <div className="text-[11px] text-slate-600">
                              Indikator: <span className="font-semibold text-slate-800">{cand.indikatorKinerja}</span>
                            </div>
                          )}
                          <div className="flex flex-wrap items-center gap-3 pt-1">
                            <label className="flex items-center gap-1.5 text-[11px] font-bold text-slate-700">
                              Target:
                              <input
                                type="number"
                                value={cand.target}
                                onChange={(e) => setSkpCandidates(prev => prev.map(p => p.id === cand.id ? { ...p, target: Number(e.target.value) } : p))}
                                className="w-16 px-2 py-0.5 rounded border border-slate-300 text-center font-bold"
                              />
                              <input
                                type="text"
                                value={cand.satuan}
                                onChange={(e) => setSkpCandidates(prev => prev.map(p => p.id === cand.id ? { ...p, satuan: e.target.value } : p))}
                                className="w-20 px-2 py-0.5 rounded border border-slate-300 text-xs"
                              />
                            </label>
                            <label className="flex items-center gap-1.5 text-[11px] font-bold text-blue-700">
                              Realisasi:
                              <input
                                type="number"
                                value={cand.realisasi}
                                onChange={(e) => setSkpCandidates(prev => prev.map(p => p.id === cand.id ? { ...p, realisasi: Number(e.target.value) } : p))}
                                className="w-16 px-2 py-0.5 rounded border border-slate-300 text-center font-bold text-blue-700"
                              />
                            </label>
                            {cand.umpanBalik && (
                              <span className="text-[11px] text-emerald-700 font-semibold">
                                Umpan Balik: {cand.umpanBalik}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="p-4 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  setPendingSkpFileMeta(null);
                  setSkpCandidates([]);
                  setSkpParseError('');
                }}
                className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-200"
              >
                Batal
              </button>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => applySkpDocumentAndRhk('ATTACH_ONLY')}
                  className="px-4 py-2 rounded-xl text-xs font-bold bg-white hover:bg-slate-100 text-slate-800 border border-slate-300"
                >
                  Lampirkan SKP Saja
                </button>
                {skpCandidates.length > 0 && (
                  <>
                    {(doc?.items?.length || 0) > 0 && (
                      <button
                        type="button"
                        onClick={() => applySkpDocumentAndRhk('APPEND_RHK')}
                        className="px-4 py-2 rounded-xl text-xs font-bold bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200"
                      >
                        Tambahkan ke RHK Ada
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => applySkpDocumentAndRhk('REPLACE_RHK')}
                      className="px-5 py-2 rounded-xl text-xs font-black bg-cyan-600 hover:bg-cyan-700 text-white shadow-md shadow-cyan-900/20 flex items-center gap-1.5"
                    >
                      <i className="bi bi-check2-circle"></i>
                      Terapkan Butir RHK Mengikuti SKP
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

    </div>
  );
};
