import { useState } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { supabase } from '@/integrations/supabase/client';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useToast } from '@/hooks/use-toast';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, CircleDollarSign, Clock3, X } from 'lucide-react';
import UpiTransferDialog from '@/components/UpiTransferDialog';

interface AdminPaymentReviewProps {
  adminId: string;
  members: any[];
}

export default function AdminPaymentReview({ adminId, members }: AdminPaymentReviewProps) {
  const { user } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [selectedRepayment, setSelectedRepayment] = useState<any>(null);

  const { data: paymentRequests = [] } = useQuery({
    queryKey: ['admin_payment_requests', adminId],
    queryFn: async () => {
      const { data, error } = await supabase.from('upi_payment_requests').select('*')
        .eq('admin_id', adminId).order('created_at', { ascending: false }).limit(50);
      if (error) throw error;
      return data ?? [];
    },
    enabled: !!adminId,
  });

  const { data: reimbursementRequests = [] } = useQuery({
    queryKey: ['admin_reimbursements', adminId],
    queryFn: async () => {
      const { data, error } = await supabase.from('room_reimbursements').select('*')
        .eq('admin_id', adminId).order('created_at', { ascending: false }).limit(50);
      if (error) throw error;
      return data ?? [];
    },
    enabled: !!adminId,
  });

  const refreshRecords = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['admin_payment_requests', adminId] }),
      queryClient.invalidateQueries({ queryKey: ['admin_reimbursements', adminId] }),
      queryClient.invalidateQueries({ queryKey: ['contributions'] }),
      queryClient.invalidateQueries({ queryKey: ['purse_transactions'] }),
      queryClient.invalidateQueries({ queryKey: ['personal_wallet'] }),
    ]);
  };

  const reviewPayment = async (requestId: string, approve: boolean) => {
    const { error } = await supabase.rpc('review_upi_payment_request', { _request_id: requestId, _approve: approve });
    if (error) {
      toast({ title: 'Could not review payment', description: error.message, variant: 'destructive' });
      return;
    }
    await refreshRecords();
    toast({ title: approve ? 'Payment approved' : 'Payment declined', description: approve ? 'The room records were updated.' : 'The member can submit a corrected request.' });
  };

  const rejectRepayment = async (requestId: string) => {
    const { error } = await supabase.from('room_reimbursements')
      .update({ status: 'rejected', reviewed_by: user?.id ?? null })
      .eq('id', requestId).eq('status', 'pending');
    if (error) {
      toast({ title: 'Could not decline request', description: error.message, variant: 'destructive' });
      return;
    }
    await refreshRecords();
    toast({ title: 'Repayment request declined' });
  };

  const completeRepayment = async (reference: string) => {
    if (!selectedRepayment) throw new Error('Select a repayment request first.');
    const { error } = await supabase.rpc('mark_room_reimbursement_paid', {
      _reimbursement_id: selectedRepayment.id,
      _reference: reference,
    });
    if (error) throw error;
    await refreshRecords();
    setSelectedRepayment(null);
    toast({ title: 'Repayment recorded', description: 'The room fund and member history were updated.' });
  };

  const getMember = (profileId: string) => members.find((member) => member.id === profileId);
  const badgeFor = (status: string) => (
    <Badge variant={status === 'approved' || status === 'paid' ? 'secondary' : status === 'rejected' ? 'destructive' : 'outline'}>
      {status === 'approved' ? 'Approved' : status === 'paid' ? 'Paid' : status === 'rejected' ? 'Declined' : 'Pending'}
    </Badge>
  );

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader><CardTitle className="flex items-center gap-2 text-base"><CircleDollarSign className="h-4 w-4 text-primary" />Incoming UPI payments</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          {paymentRequests.length === 0 ? <p className="text-sm text-muted-foreground">No payment requests yet.</p> : paymentRequests.map((request: any) => (
            <div key={request.id} className="flex flex-col gap-3 border-b border-border pb-3 last:border-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-medium text-foreground">{request.member_name}</p>
                  {badgeFor(request.status)}
                </div>
                <p className="text-sm text-muted-foreground">
                  {request.payment_type === 'contribution' ? `Term ${request.term} · ${request.month}/${request.year}` : 'Room fund top-up'}
                  {' · '}₹{Number(request.amount).toLocaleString('en-IN')}
                </p>
                <p className="break-all text-xs text-muted-foreground">Ref {request.reference_number} · {new Date(request.created_at).toLocaleString()}</p>
              </div>
              {request.status === 'pending' && (
                <div className="flex shrink-0 gap-2">
                  <Button size="sm" onClick={() => reviewPayment(request.id, true)}><Check className="mr-1 h-4 w-4" />Approve</Button>
                  <Button size="sm" variant="outline" onClick={() => reviewPayment(request.id, false)}><X className="mr-1 h-4 w-4" />Decline</Button>
                </div>
              )}
            </div>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="flex items-center gap-2 text-base"><Clock3 className="h-4 w-4 text-primary" />Member repayment requests</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          {reimbursementRequests.length === 0 ? <p className="text-sm text-muted-foreground">No member repayment requests yet.</p> : reimbursementRequests.map((request: any) => {
            const member = getMember(request.recipient_profile_id);
            return (
              <div key={request.id} className="flex flex-col gap-3 border-b border-border pb-3 last:border-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-medium text-foreground">{member?.name ?? 'Room member'}</p>
                    {badgeFor(request.status)}
                  </div>
                  <p className="break-words text-sm text-muted-foreground">{request.description} · ₹{Number(request.amount).toLocaleString('en-IN')}</p>
                  <p className="break-all text-xs text-muted-foreground">
                    {new Date(`${request.expense_date}T00:00:00`).toLocaleDateString()}
                    {member?.upi_id ? ` · ${member.upi_id}` : ' · UPI ID not added'}
                    {request.payment_reference ? ` · Ref ${request.payment_reference}` : ''}
                  </p>
                </div>
                {request.status === 'pending' && (
                  <div className="flex shrink-0 gap-2">
                    <Button
                      size="sm"
                      disabled={!member?.upi_id}
                      onClick={() => setSelectedRepayment({ ...request, recipientName: member?.name ?? 'Room member', recipientUpiId: member?.upi_id ?? '' })}
                    >Pay via UPI</Button>
                    <Button size="sm" variant="outline" onClick={() => rejectRepayment(request.id)}>Decline</Button>
                  </div>
                )}
              </div>
            );
          })}
        </CardContent>
      </Card>

      {selectedRepayment && (
        <UpiTransferDialog
          open={!!selectedRepayment}
          onOpenChange={(open) => { if (!open) setSelectedRepayment(null); }}
          recipientUpiId={selectedRepayment.recipientUpiId}
          recipientName={selectedRepayment.recipientName}
          amount={Number(selectedRepayment.amount)}
          note={`Repayment: ${selectedRepayment.description}`}
          title="Repay member"
          direction="payout"
          onSubmitReference={completeRepayment}
        />
      )}
    </div>
  );
}