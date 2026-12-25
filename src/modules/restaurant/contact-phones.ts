/**
 * The two phones of a restaurant as they are stored (both already cleaned). The first is the one everybody sees, so it is never empty while the second is
 * filled: a lone second phone moves up. The same number twice is one phone.
 */
export function orderPhones(first: string | null, second: string | null): { phone: string | null; phone2: string | null } {
  const phone = first ?? second;
  return { phone, phone2: second === phone ? null : second };
}
