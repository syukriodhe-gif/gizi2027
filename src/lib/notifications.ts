/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export const NOTIF_MESSAGES = {
  // Profil dan Master Menu
  PROFILE_MENU_SAVING: "Proses menyimpan perubahan.",
  PROFILE_MENU_SUCCESS: "Data profil berhasil diperbarui.",
  PROFILE_MENU_ERROR: "Gagal menyimpan perubahan.",

  // Data Operasional (Penerima Manfaat, Sandbox Gizi, PO Bahan, Menu IKSS)
  OPERATIONAL_SUCCESS: "Data telah tersimpan.",

  // Panel Admin dan SOP (Sangat Krusial)
  SOP_CONFIRM_SAVE: "Simpan perubahan SOP?",
  SOP_SAVE_SUCCESS: "SOP telah diperbarui.",

  // Error Umum
  GENERAL_SAVE_ERROR: "Gagal menyimpan data. Periksa koneksi Anda.",
} as const;

export type NoticeTone = "success" | "error" | "info";
