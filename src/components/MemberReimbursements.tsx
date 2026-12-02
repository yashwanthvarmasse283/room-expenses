import { useState } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { supabase } from '@/integrations/supabase/client';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/hooks/use-toast';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Banknote, Plus } from 'lucide-react';

export default function MemberReimbursements() {
  const { profile, role, isViewOnly } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');
  const [expenseDate, setExpenseDate] = useState(new Date().toISOString().slice(0, 10));
  const [saving, setSaving] = useState(false);

  const { data: requests = [] } = useQuery({
    queryKey: ['member_reimbursements', profile?.id],
    queryFn: async () => {
      if (!profile) return [];
      const { data, error } = await supabase.from('room_reimbursements').select('*')
        .eq('recipient_profile_id', profile.id).order('created_at', { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
    enabled: role === 'user' && !!profile?.id,
  });

  if (role !== 'user' || !profile?.admin_id) return null;

  const reset = () => {
    setAmount('');
    setDescription('');
    setExpenseDate(new Date().toISOString().slice(0, 10));
  };

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const requestedAmount = Number(amount);
    if (!Number.isFinite(requestedAmount) || requestedAmount <= 0 || !description.trim()) return;

    setSaving(true);
    const { error } = await supabase.from('room_reimbursements').insert({
      admin_id: profile.admin_id,
      recipient_profile_id: profile.id,
      description: description.trim(),
      amount: requestedAmount,
      expense_date: expenseDate,
      status: 'pending',
    });
    setSaving(false);
    if (error) {
      toast({ title: 'Could not submit request', description: error.message, variant: 'destructive' });
      return;
    }

    await queryClient.invalidateQueries({ queryKey: ['member_reimbursements', profile.id] });
    toast({ title: 'Repayment requested', description: 'Your room admin will review it.' });
    setOpen(false);
    reset();
  };

  const statusBadge = (status: string) => (
    <Badge variant={status === 'paid' ? 'secondary' : status === 'rejected' ? 'destructive' : 'outline'}>
      {status === 'paid' ? 'Paid' : status === 'rejected' ? 'Declined' : 'Pending'}
    </Badge>
  );

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-3">
        <CardTitle className="flex items-center gap-2 text-base"><Banknote className="h-4 w-4 text-primary" />Repayments</CardTitle>
        <Dialog open={open} onOpenChange={(nextOpen) => { setOpen(nextOpen); if (!nextOpen) reset(); }}>
          <DialogTrigger asChild>
            <Button size="sm" disabled={isViewOnly || !profile.upi_id}>
              <Plus className="mr-1 h-4 w-4" />Request repayment
            </Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader><DialogTitle>Request repayment</DialogTitle></DialogHeader>
            <form className="space-y-4" onSubmit={submit}>
              <div className="space-y-2">
                <Label htmlFor="repayment-description">What did you pay for?</Label>
                <Textarea id="repayment-description" value={description} onChange={(event) => setDescription(event.target.value)} maxLength={240} required />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-2"><Label htmlFor="repayment-amount">Amount (₹)</Label><Input id="repayment-amount" type="number" min="0.01" step="0.01" inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} required /></div>
                <div className="space-y-2"><Label htmlFor="repayment-date">Date paid</Label><Input id="repayment-date" type="date" value={expenseDate} onChange={(event) => setExpenseDate(event.target.value)} required /></div>
              </div>
              <p className="text-xs text-muted-foreground">The admin will review your request and pay your saved UPI ID manually.</p>
              <Button className="w-full" type="submit" disabled={saving || !Number(amount) || !description.trim()}>{saving ? 'Submitting…' : 'Submit request'}</Button>
            </form>
          </DialogContent>
        </Dialog>
      </CardHeader>
      <CardContent className="space-y-3">
        {!profile.upi_id && <p className="text-sm text-muted-foreground">Add your UPI ID in Account Settings before requesting a repayment.</p>}
        {requests.length === 0 ? (
          <p className="text-sm text-muted-foreground">No repayment requests yet.</p>
        ) : (
          requests.map((request: any) => (
            <div key={request.id} className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3 last:border-0 last:pb-0">
              <div className="min-w-0">
                <p className="break-words text-sm font-medium text-foreground">{request.description}</p>
                <p className="text-xs text-muted-foreground">{new Date(`${request.expense_date}T00:00:00`).toLocaleDateString()} · ₹{Number(request.amount).toLocaleString('en-IN')}</p>
                {request.payment_reference && <p className="text-xs text-muted-foreground">UPI ref: {request.payment_reference}</p>}
              </div>
              {statusBadge(request.status)}
            </div>
          ))
        )}
      </CardContent>
    </Card>
  );
}