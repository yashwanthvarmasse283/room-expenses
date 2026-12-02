import { useEffect, useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useToast } from '@/hooks/use-toast';
import { buildAndroidUpiIntent, buildUpiPayUri, isValidUtr } from '@/lib/upiPayments';
import { QRCodeSVG } from 'qrcode.react';
import { Copy, QrCode, Smartphone } from 'lucide-react';

const UPI_APPS = [
  { name: 'Google Pay', scheme: 'tez://upi/pay', packageName: 'com.google.android.apps.nbu.paisa.user' },
  { name: 'PhonePe', scheme: 'phonepe://pay', packageName: 'com.phonepe.app' },
  { name: 'Paytm', scheme: 'paytmmp://pay', packageName: 'net.one97.paytm' },
  { name: 'BHIM UPI', scheme: 'upi://pay', packageName: 'in.org.npci.upiapp' },
];

interface UpiTransferDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  recipientUpiId: string;
  recipientName: string;
  amount: number;
  note: string;
  title: string;
  direction: 'collect' | 'payout';
  onSubmitReference: (reference: string) => Promise<void>;
}

export default function UpiTransferDialog({
  open,
  onOpenChange,
  recipientUpiId,
  recipientName,
  amount,
  note,
  title,
  direction,
  onSubmitReference,
}: UpiTransferDialogProps) {
  const { toast } = useToast();
  const [showQr, setShowQr] = useState(false);
  const [enterReference, setEnterReference] = useState(false);
  const [reference, setReference] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [referenceError, setReferenceError] = useState('');
  const upiUri = useMemo(() => buildUpiPayUri({ recipientUpiId, recipientName, amount, note }), [recipientUpiId, recipientName, amount, note]);

  useEffect(() => {
    if (!open) {
      setShowQr(false);
      setEnterReference(false);
      setReference('');
      setReferenceError('');
      setSubmitting(false);
    }
  }, [open]);

  const copyUpiId = async () => {
    try {
      await navigator.clipboard.writeText(recipientUpiId);
      toast({ title: 'UPI ID copied', description: recipientUpiId });
    } catch {
      toast({ title: 'Could not copy UPI ID', description: 'Select and copy the ID manually.', variant: 'destructive' });
    }
  };

  const launchApp = (app: typeof UPI_APPS[number]) => {
    const android = /android/i.test(navigator.userAgent);
    const target = android
      ? buildAndroidUpiIntent(upiUri, app.packageName)
      : `${app.scheme}?${upiUri.split('?')[1] ?? ''}`;
    setEnterReference(true);
    window.location.href = target;
  };

  const submitReference = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const cleanReference = reference.trim();
    if (!isValidUtr(cleanReference)) {
      setReferenceError('Enter the 12-digit UPI reference shown in your payment app.');
      return;
    }

    setSubmitting(true);
    setReferenceError('');
    try {
      await onSubmitReference(cleanReference);
      onOpenChange(false);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'The transfer could not be recorded.';
      setReferenceError(message);
    } finally {
      setSubmitting(false);
    }
  };

  const isPayout = direction === 'payout';

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          <div className="flex items-center justify-between gap-3 border-b border-border pb-3">
            <div className="min-w-0">
              <p className="text-sm font-medium text-foreground">{recipientName}</p>
              <p className="break-all font-mono text-xs text-muted-foreground">{recipientUpiId}</p>
            </div>
            <Button type="button" variant="outline" size="icon" aria-label="Copy UPI ID" onClick={copyUpiId}>
              <Copy className="h-4 w-4" />
            </Button>
          </div>

          <div className="flex items-center justify-between text-sm">
            <span className="text-muted-foreground">{isPayout ? 'Sending' : 'Paying'}</span>
            <span className="text-lg font-semibold text-foreground">₹{amount.toLocaleString('en-IN')}</span>
          </div>

          {enterReference ? (
            <form className="space-y-3" onSubmit={submitReference}>
              <p className="text-sm text-muted-foreground">
                {isPayout
                  ? 'After sending the payment, enter its reference. The room fund is recorded only after this confirmation.'
                  : 'After paying in your UPI app, enter the reference. The room admin will review it before balances change.'}
              </p>
              <div className="space-y-2">
                <Label htmlFor="upi-reference">12-digit UPI reference</Label>
                <Input
                  id="upi-reference"
                  inputMode="numeric"
                  autoComplete="off"
                  maxLength={12}
                  value={reference}
                  onChange={(event) => {
                    setReference(event.target.value.replace(/\D/g, '').slice(0, 12));
                    setReferenceError('');
                  }}
                  placeholder="123456789012"
                  required
                />
                {referenceError && <p role="alert" className="text-sm text-destructive">{referenceError}</p>}
              </div>
              <Button className="w-full" type="submit" disabled={submitting || !isValidUtr(reference)}>
                {submitting ? 'Recording…' : isPayout ? 'Confirm repayment' : 'Submit for admin review'}
              </Button>
            </form>
          ) : showQr ? (
            <div className="space-y-3 text-center">
              <div className="inline-flex rounded-md border border-border bg-background p-4">
                <QRCodeSVG value={upiUri} size={196} />
              </div>
              <p className="text-sm text-muted-foreground">Scan with any UPI app to pay ₹{amount.toLocaleString('en-IN')}.</p>
              <div className="flex flex-wrap justify-center gap-2">
                <Button type="button" onClick={() => setEnterReference(true)}>I completed the transfer</Button>
                <Button type="button" variant="outline" onClick={() => setShowQr(false)}>Back</Button>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="grid gap-2 sm:grid-cols-2">
                {UPI_APPS.map((app) => (
                  <Button key={app.name} type="button" variant="outline" className="h-11 justify-start" onClick={() => launchApp(app)}>
                    <Smartphone className="mr-2 h-4 w-4 text-primary" />{app.name}
                  </Button>
                ))}
              </div>
              <Button type="button" variant="ghost" className="w-full" onClick={() => setShowQr(true)}>
                <QrCode className="mr-2 h-4 w-4" />Show payment QR code
              </Button>
              <p className="text-xs text-muted-foreground">
                Transfers happen in your UPI app. This screen records the reference you provide; it cannot verify a bank transfer automatically.
              </p>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}