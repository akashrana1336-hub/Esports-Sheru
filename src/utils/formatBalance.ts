/**
 * Format wallet/prize amounts as clean whole numbers without `.00` decimals.
 */
export function formatBalanceNumber(value: unknown, useGrouping = true): string {
  const num = Number(value);
  if (!Number.isFinite(num)) return '0';
  const rounded = Math.round(num);
  return useGrouping ? rounded.toLocaleString('en-IN') : String(rounded);
}

/**
 * Derive a deterministic, URL-safe unique referral code from user data.
 */
export function getUserReferralCode(username?: string, uid?: string, existingCode?: string): string {
  const cleanedExisting = (existingCode || '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  if (cleanedExisting.length >= 4) {
    return cleanedExisting;
  }
  const cleanName = (username || 'SHERU')
    .replace(/[^a-zA-Z0-9]/g, '')
    .toUpperCase()
    .slice(0, 6);
  const uidTail = (uid || '')
    .replace(/[^a-zA-Z0-9]/g, '')
    .toUpperCase()
    .slice(0, 4);
  if (cleanName && uidTail) {
    return `${cleanName}${uidTail}`;
  }
  return cleanName || uidTail || 'SHERUESP';
}
