export interface UpiTransferDetails {
  recipientUpiId: string;
  recipientName: string;
  amount: number;
  note: string;
}

export function buildUpiPayUri({ recipientUpiId, recipientName, amount, note }: UpiTransferDetails): string {
  const params = new URLSearchParams({
    pa: recipientUpiId.trim(),
    pn: recipientName.trim() || 'Room member',
    tn: note.trim() || 'Room payment',
    cu: 'INR',
  });

  if (Number.isFinite(amount) && amount > 0) params.set('am', String(amount));
  return `upi://pay?${params.toString()}`;
}

export function buildAndroidUpiIntent(upiUri: string, packageName: string): string {
  const query = upiUri.split('?')[1] ?? '';
  return `intent://pay?${query}#Intent;scheme=upi;package=${packageName};end`;
}

export function isValidUtr(reference: string): boolean {
  return /^\d{12}$/.test(reference.trim());
}