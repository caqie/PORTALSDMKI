import React, { useState, useRef, useEffect, useMemo } from 'react';
import { Pegawai, PPPKPenugasanPenilai } from '../../../types';
import {
  matchesNameOrNipQuery,
  isSameNip,
  isSameUnitKerja,
  isGenericRootUnit
} from '../../../services/pppkPenilaianModuleService';

interface SearchablePegawaiSelectProps {
  options: Pegawai[];
  value: string;
  onChange: (nip: string, selected?: Pegawai) => void;
  placeholder?: string;
  searchPlaceholder?: string;
  allowClear?: boolean;
  required?: boolean;
  disabled?: boolean;
  preferredUnitKerja?: string;
  variant?: 'light' | 'dark';
  className?: string;
}

export const SearchablePegawaiSelect: React.FC<SearchablePegawaiSelectProps> = ({
  options,
  value,
  onChange,
  placeholder = '-- Pilih Pegawai --',
  searchPlaceholder = 'Ketik Nama atau NIP pegawai...',
  allowClear = true,
  required = false,
  disabled = false,
  preferredUnitKerja,
  variant = 'light',
  className = ''
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState('');
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const selectedPegawai = useMemo(
    () => (options || []).find(p => p && isSameNip(p.nip, value)),
    [options, value]
  );

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  useEffect(() => {
    if (isOpen) {
      setTimeout(() => inputRef.current?.focus(), 10);
    } else {
      setQuery('');
    }
  }, [isOpen]);

  const sortedAndFiltered = useMemo(() => {
    const list = (options || []).filter(p =>
      p && matchesNameOrNipQuery(query, p.nama, p.nip, [p.jabatan, p.unitKerja, p.bagian, p.subBagian])
    );

    if (preferredUnitKerja && !isGenericRootUnit(preferredUnitKerja)) {
      return [...list].sort((a, b) => {
        const aSame = isSameUnitKerja(a.unitKerja, preferredUnitKerja) ? 1 : 0;
        const bSame = isSameUnitKerja(b.unitKerja, preferredUnitKerja) ? 1 : 0;
        if (aSame !== bSame) return bSame - aSame;
        return (a.nama || '').localeCompare(b.nama || '');
      });
    }

    return [...list].sort((a, b) => (a.nama || '').localeCompare(b.nama || ''));
  }, [options, query, preferredUnitKerja]);

  const isDark = variant === 'dark';

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      {/* Hidden native input for HTML5 required validation */}
      {required && (
        <input
          type="text"
          value={value || ''}
          onChange={() => {}}
          required
          tabIndex={-1}
          aria-hidden="true"
          className="sr-only"
        />
      )}

      <div
        role="button"
        tabIndex={disabled ? -1 : 0}
        onClick={() => !disabled && setIsOpen(prev => !prev)}
        onKeyDown={(e) => {
          if (!disabled && (e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault();
            setIsOpen(prev => !prev);
          } else if (e.key === 'Escape') {
            setIsOpen(false);
          }
        }}
        className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl border text-xs transition-all select-none ${
          disabled ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'
        } ${
          isDark
            ? 'bg-slate-800/90 border-slate-700 text-amber-300 hover:border-slate-500'
            : 'bg-white border-slate-300 text-slate-900 hover:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-500'
        }`}
      >
        <div className="truncate flex-1 text-left">
          {selectedPegawai ? (
            <span className="font-bold">
              {selectedPegawai.nama}{' '}
              <span className={`font-mono font-normal text-[11px] ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                ({selectedPegawai.nip})
              </span>
            </span>
          ) : (
            <span className={isDark ? 'text-slate-400' : 'text-slate-400 font-medium'}>
              {placeholder}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {allowClear && selectedPegawai && !disabled && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onChange('', undefined);
              }}
              className={`p-0.5 rounded hover:bg-slate-200/60 ${isDark ? 'text-slate-400 hover:text-white hover:bg-slate-700' : 'text-slate-400 hover:text-slate-700'}`}
              title="Kosongkan pilihan"
            >
              <i className="bi bi-x-lg text-[10px]"></i>
            </button>
          )}
          <i className={`bi bi-chevron-${isOpen ? 'up' : 'down'} text-[10px] ${isDark ? 'text-slate-400' : 'text-slate-500'}`}></i>
        </div>
      </div>

      {isOpen && (
        <div className="absolute left-0 right-0 mt-1.5 z-50 bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden text-slate-900 min-w-[280px]">
          <div className="p-2.5 bg-slate-50 border-b border-slate-200 flex items-center gap-2">
            <i className="bi bi-search text-slate-400 text-xs"></i>
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  setIsOpen(false);
                } else if (e.key === 'Enter' && sortedAndFiltered.length > 0) {
                  e.preventDefault();
                  const first = sortedAndFiltered[0];
                  onChange(first.nip, first);
                  setIsOpen(false);
                }
              }}
              placeholder={searchPlaceholder}
              className="w-full bg-white px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="text-slate-400 hover:text-slate-600 p-1"
                title="Hapus kata kunci"
              >
                <i className="bi bi-x-circle-fill text-xs"></i>
              </button>
            )}
          </div>

          <div className="max-h-60 overflow-y-auto divide-y divide-slate-100">
            {sortedAndFiltered.length === 0 ? (
              <div className="py-6 px-4 text-center text-xs text-slate-500">
                Tidak ada pegawai yang cocok dengan "<span className="font-bold text-slate-700">{query}</span>".
              </div>
            ) : (
              sortedAndFiltered.map(p => {
                const isSelected = isSameNip(p.nip, value);
                const sameUnit = Boolean(
                  preferredUnitKerja &&
                  !isGenericRootUnit(preferredUnitKerja) &&
                  isSameUnitKerja(p.unitKerja, preferredUnitKerja)
                );

                return (
                  <button
                    key={p.nip || p.id}
                    type="button"
                    onClick={() => {
                      onChange(p.nip, p);
                      setIsOpen(false);
                    }}
                    className={`w-full text-left px-3.5 py-2.5 hover:bg-indigo-50/70 transition-colors flex items-start justify-between gap-2 ${
                      isSelected ? 'bg-indigo-50 border-l-4 border-l-indigo-600' : ''
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-xs font-bold text-slate-900 truncate">{p.nama}</span>
                        {sameUnit && (
                          <span className="px-1.5 py-0.2 rounded text-[9px] font-black bg-emerald-100 text-emerald-800 border border-emerald-200">
                            Satu Unit
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] font-mono text-slate-500 mt-0.5">NIP: {p.nip}</div>
                      <div className="text-[11px] text-slate-600 truncate">
                        {p.jabatan} {p.unitKerja ? `• ${p.unitKerja}` : ''}
                      </div>
                    </div>
                    {isSelected && <i className="bi bi-check-circle-fill text-indigo-600 text-sm shrink-0 mt-1"></i>}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};

interface SearchableAssignmentSelectProps {
  assignments: PPPKPenugasanPenilai[];
  value: string;
  onChange: (assignmentId: string) => void;
  placeholder?: string;
  searchPlaceholder?: string;
  className?: string;
}

export const SearchableAssignmentSelect: React.FC<SearchableAssignmentSelectProps> = ({
  assignments,
  value,
  onChange,
  placeholder = '-- Pilih Subjek PPPK --',
  searchPlaceholder = 'Ketik Nama atau NIP PPPK...',
  className = ''
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState('');
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const selectedAssign = useMemo(
    () => (assignments || []).find(a => a && a.id === value),
    [assignments, value]
  );

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  useEffect(() => {
    if (isOpen) {
      setTimeout(() => inputRef.current?.focus(), 10);
    } else {
      setQuery('');
    }
  }, [isOpen]);

  const filtered = useMemo(() => {
    return (assignments || []).filter(a =>
      a &&
      matchesNameOrNipQuery(query, a.pppkNama, a.pppkNip, [
        a.pppkJabatan,
        a.pppkUnitKerja,
        a.pejabatPenilaiNama,
        a.status
      ])
    );
  }, [assignments, query]);

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <button
        type="button"
        onClick={() => setIsOpen(prev => !prev)}
        className="w-full min-w-[230px] flex items-center justify-between gap-2 px-3 py-2 bg-slate-50 hover:bg-white rounded-xl border border-slate-300 text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer"
      >
        <span className="truncate text-left">
          {selectedAssign
            ? `${selectedAssign.pppkNama} (${selectedAssign.pppkNip})`
            : placeholder}
        </span>
        <i className={`bi bi-chevron-${isOpen ? 'up' : 'down'} text-[10px] text-slate-500 shrink-0`}></i>
      </button>

      {isOpen && (
        <div className="absolute right-0 mt-1.5 z-50 w-80 max-w-[90vw] bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden text-slate-900">
          <div className="p-2.5 bg-slate-50 border-b border-slate-200 flex items-center gap-2">
            <i className="bi bi-search text-slate-400 text-xs"></i>
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  setIsOpen(false);
                } else if (e.key === 'Enter' && filtered.length > 0) {
                  e.preventDefault();
                  onChange(filtered[0].id);
                  setIsOpen(false);
                }
              }}
              placeholder={searchPlaceholder}
              className="w-full bg-white px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <div className="max-h-60 overflow-y-auto divide-y divide-slate-100">
            {filtered.length === 0 ? (
              <div className="py-5 px-4 text-center text-xs text-slate-500">
                Tidak ada PPPK cocok dengan "<span className="font-bold">{query}</span>".
              </div>
            ) : (
              filtered.map(a => {
                const isSelected = a.id === value;
                return (
                  <button
                    key={a.id}
                    type="button"
                    onClick={() => {
                      onChange(a.id);
                      setIsOpen(false);
                    }}
                    className={`w-full text-left px-3.5 py-2.5 hover:bg-indigo-50/70 transition-colors flex items-start justify-between gap-2 ${
                      isSelected ? 'bg-indigo-50 border-l-4 border-l-indigo-600' : ''
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-bold text-slate-900 truncate">{a.pppkNama}</div>
                      <div className="text-[11px] font-mono text-slate-500">NIP: {a.pppkNip}</div>
                      <div className="text-[10px] text-slate-500 truncate mt-0.5">
                        {a.pppkUnitKerja || 'DJKI'} &bull; {(a.status || '-').replace(/_/g, ' ')}
                      </div>
                    </div>
                    {isSelected && <i className="bi bi-check-circle-fill text-indigo-600 text-sm shrink-0 mt-1"></i>}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};
