/**
 * Mask a phone for logs and DTOs (`+3816•••••12`): keep the first 5 and last 2
 * digits. A value of 7 chars or fewer collapses to bullets — first 5 + last 2
 * would otherwise reveal it whole.
 */
export function maskPhone(phone: string): string {
  return phone.length <= 7
    ? '•••••'
    : `${phone.slice(0, 5)}•••••${phone.slice(-2)}`;
}
