/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export function isTrustedOAuthOrigin(origin: string): boolean {
  return typeof window !== "undefined" && origin === window.location.origin;
}

export function getOAuthCallbackUrlPreview(): string {
  if (typeof window === "undefined") return "/auth/callback";
  return `${window.location.origin}/auth/callback`;
}
