/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useRef, useEffect, useMemo, useCallback } from "react";
import { createPortal } from "react-dom";
import { TKPIItem } from "../types";
import { ChevronDown, AlertCircle, Search } from "lucide-react";

interface SearchableTkpiDropdownProps {
  tkpiList: TKPIItem[];
  selectedValue: string;
  onChange: (tkpiId: string) => void;
  id?: string;
  minimal?: boolean;
}

interface FloatingCoords {
  top?: number;
  bottom?: number;
  left: number;
  width: number;
  maxHeight: number;
  placement: "bottom" | "top";
}

export default function SearchableTkpiDropdown({
  tkpiList,
  selectedValue,
  onChange,
  id,
  minimal = false
}: SearchableTkpiDropdownProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [highlightedIndex, setHighlightedIndex] = useState<number>(-1);
  const [coords, setCoords] = useState<FloatingCoords | null>(null);

  const dropdownRef = useRef<HTMLDivElement>(null);
  const triggerWrapRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const selectedItem = useMemo(() => {
    return tkpiList.find((t) => t.id === selectedValue);
  }, [tkpiList, selectedValue]);

  const prevSelectedValueRef = useRef(selectedValue);

  // Sync state ONLY when selectedValue actually changes or on initial load
  useEffect(() => {
    if (prevSelectedValueRef.current !== selectedValue) {
      prevSelectedValueRef.current = selectedValue;
      const item = tkpiList.find((t) => t.id === selectedValue);
      setSearchQuery(item ? item.nama || "" : "");
    }
  }, [selectedValue, tkpiList]);

  // Initial sync on mount if searchQuery is empty but selectedValue exists
  useEffect(() => {
    if (!searchQuery && selectedValue) {
      const item = tkpiList.find((t) => t.id === selectedValue);
      if (item) {
        setSearchQuery(item.nama || "");
      }
    }
  }, [tkpiList, selectedValue]);

  const updatePosition = useCallback(() => {
    const anchor = triggerWrapRef.current;
    if (!anchor) return;
    const rect = anchor.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) return;

    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const preferredMinWidth = minimal ? 390 : Math.max(rect.width, 360);
    const width = Math.min(Math.max(rect.width, preferredMinWidth), Math.max(260, vw - 24));
    const left = Math.max(12, Math.min(rect.left, vw - width - 12));

    const spaceBelow = vh - rect.bottom - 12;
    const spaceAbove = rect.top - 12;
    const openUpward = spaceBelow < 210 && spaceAbove > spaceBelow;

    if (openUpward) {
      setCoords({
        bottom: vh - rect.top + 6,
        left,
        width,
        maxHeight: Math.min(320, Math.max(160, spaceAbove - 6)),
        placement: "top"
      });
    } else {
      setCoords({
        top: rect.bottom + 6,
        left,
        width,
        maxHeight: Math.min(320, Math.max(160, spaceBelow - 6)),
        placement: "bottom"
      });
    }
  }, [minimal]);

  useEffect(() => {
    if (!isOpen) {
      setCoords(null);
      setHighlightedIndex(-1);
      return;
    }

    updatePosition();
    const handleReposition = () => updatePosition();
    window.addEventListener("scroll", handleReposition, true);
    window.addEventListener("resize", handleReposition);
    return () => {
      window.removeEventListener("scroll", handleReposition, true);
      window.removeEventListener("resize", handleReposition);
    };
  }, [isOpen, updatePosition]);

  // Handle click outside (checking both trigger container and portaled menu)
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      const target = event.target as Node;
      const inTrigger = dropdownRef.current?.contains(target);
      const inMenu = menuRef.current?.contains(target);
      if (!inTrigger && !inMenu) {
        setIsOpen(false);
        const item = tkpiList.find((t) => t.id === selectedValue);
        setSearchQuery(item ? item.nama || "" : "");
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, [selectedValue, tkpiList]);

  // Filter list based on search input efficiently using useMemo
  const filteredList = useMemo(() => {
    if (!searchQuery) return tkpiList;
    const q = searchQuery.toLowerCase().trim();
    if (!q) return tkpiList;

    return tkpiList.filter((item) => {
      const nameMatch = (item.nama || "").toLowerCase().includes(q);
      const categoryMatch = (item.kategori || "").toLowerCase().includes(q);
      const sourceMatch = (item.sumber || "").toLowerCase().includes(q);
      return nameMatch || categoryMatch || sourceMatch;
    });
  }, [tkpiList, searchQuery]);

  // Show up to 80 matching entries for smooth scrolling
  const displayedList = useMemo(() => {
    return filteredList.slice(0, 80);
  }, [filteredList]);

  useEffect(() => {
    setHighlightedIndex(displayedList.length > 0 ? 0 : -1);
  }, [searchQuery, isOpen, displayedList.length]);

  const handleSelect = (item: TKPIItem) => {
    onChange(item.id);
    setSearchQuery(item.nama);
    setIsOpen(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!isOpen && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
      setIsOpen(true);
      return;
    }
    if (!isOpen) return;

    if (e.key === "ArrowDown") {
      e.preventDefault();
      setHighlightedIndex((prev) =>
        displayedList.length > 0 ? (prev + 1) % displayedList.length : -1
      );
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setHighlightedIndex((prev) =>
        displayedList.length > 0 ? (prev <= 0 ? displayedList.length - 1 : prev - 1) : -1
      );
    } else if (e.key === "Enter" && highlightedIndex >= 0 && displayedList[highlightedIndex]) {
      e.preventDefault();
      handleSelect(displayedList[highlightedIndex]);
    } else if (e.key === "Escape") {
      e.preventDefault();
      setIsOpen(false);
      const item = tkpiList.find((t) => t.id === selectedValue);
      setSearchQuery(item ? item.nama || "" : "");
      inputRef.current?.blur();
    }
  };

  const floatingMenu =
    isOpen && coords && typeof document !== "undefined"
      ? createPortal(
          <div
            ref={menuRef}
            style={{
              position: "fixed",
              top: coords.top,
              bottom: coords.bottom,
              left: coords.left,
              width: coords.width,
              zIndex: 9999
            }}
            className="bg-white border border-slate-200 rounded-xl shadow-[0_14px_38px_-6px_rgba(15,23,42,0.22)] ring-1 ring-slate-900/5 overflow-hidden text-left no-print"
          >
            <div className="px-3.5 py-2 bg-slate-50/90 border-b border-slate-200/80 flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-slate-600 uppercase tracking-wide">
                <Search className="w-3.5 h-3.5 text-indigo-600" />
                Pilih Bahan Makanan (TKPI)
              </span>
              <span className="text-[11px] font-semibold text-slate-500">
                {filteredList.length} bahan ditemukan
              </span>
            </div>

            <div
              style={{ maxHeight: coords.maxHeight }}
              className="overflow-y-auto overscroll-contain divide-y divide-slate-100 bg-white [scrollbar-width:auto] [&::-webkit-scrollbar]:w-2.5 [&::-webkit-scrollbar-track]:bg-slate-100 [&::-webkit-scrollbar-thumb]:bg-slate-400/80 [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb:hover]:bg-slate-500"
            >
              {displayedList.length > 0 ? (
                <>
                  {displayedList.map((t, idx) => {
                    const isSelected = t.id === selectedValue;
                    const isHighlighted = idx === highlightedIndex;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          handleSelect(t);
                        }}
                        onMouseEnter={() => setHighlightedIndex(idx)}
                        className={`w-full text-left px-4 py-2.5 transition-colors flex flex-col gap-0.5 cursor-pointer ${
                          isSelected
                            ? "bg-indigo-50 text-indigo-900"
                            : isHighlighted
                              ? "bg-slate-50 text-slate-900"
                              : "bg-white text-slate-800 hover:bg-slate-50"
                        }`}
                      >
                        <span className={`text-[13px] font-bold leading-snug ${isSelected ? "text-indigo-800" : "text-slate-900"}`}>
                          {t.nama}
                        </span>
                        <span className="text-[11px] text-slate-500 font-medium leading-tight">
                          [{t.kategori || t.sumber || "Umum"}] {t.sumber}
                        </span>
                      </button>
                    );
                  })}
                  {filteredList.length > 80 && (
                    <div className="px-4 py-2.5 text-center text-[11px] text-slate-500 font-medium bg-slate-50 border-t border-slate-100">
                      Menampilkan 80 dari {filteredList.length} hasil. Ketik lebih spesifik untuk menyaring.
                    </div>
                  )}
                </>
              ) : (
                <div className="p-4 text-center text-xs text-rose-600 font-semibold flex flex-col items-center justify-center gap-1.5 bg-rose-50/30">
                  <AlertCircle className="w-4 h-4 text-rose-500" />
                  <span>(bahan tidak ada hubungi Odhe Gizi|082271095251)</span>
                </div>
              )}
            </div>
          </div>,
          document.body
        )
      : null;

  return (
    <div ref={dropdownRef} className="relative w-full" id={id}>
      <div ref={triggerWrapRef} className="relative flex items-center justify-center">
        <input
          ref={inputRef}
          type="text"
          value={searchQuery}
          title={selectedItem?.nama || searchQuery || "Ketik untuk mencari bahan TKPI"}
          onFocus={(e) => {
            setIsOpen(true);
            e.target.select();
          }}
          onChange={(e) => {
            setIsOpen(true);
            setSearchQuery(e.target.value);
          }}
          onKeyDown={handleKeyDown}
          placeholder={minimal ? "Pilih bahan..." : "Ketik untuk mencari bahan..."}
          className={
            minimal
              ? `w-full rounded-md px-1.5 py-1 pr-5 text-xs font-bold text-slate-950 transition-all focus:outline-none ${
                  isOpen
                    ? "bg-white ring-2 ring-indigo-500 shadow-xs text-left"
                    : "bg-transparent hover:bg-white/80 text-center"
                }`
              : "w-full bg-white border border-slate-200 rounded-lg p-2 pr-8 text-xs text-slate-900 font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 shadow-xs"
          }
        />
        <button
          type="button"
          onMouseDown={(e) => {
            e.preventDefault();
            if (isOpen) {
              setIsOpen(false);
            } else {
              inputRef.current?.focus();
              setIsOpen(true);
            }
          }}
          className={
            minimal
              ? "absolute right-0.5 top-0 bottom-0 px-1 flex items-center justify-center text-slate-400 hover:text-indigo-600 cursor-pointer"
              : "absolute right-0 top-0 bottom-0 px-2 flex items-center justify-center text-slate-400 hover:text-indigo-600 cursor-pointer"
          }
          tabIndex={-1}
        >
          <ChevronDown className={`transition-transform duration-150 ${isOpen ? "rotate-180 text-indigo-600" : ""} ${minimal ? "w-3 h-3" : "w-3.5 h-3.5"}`} />
        </button>
      </div>
      {floatingMenu}
    </div>
  );
}
