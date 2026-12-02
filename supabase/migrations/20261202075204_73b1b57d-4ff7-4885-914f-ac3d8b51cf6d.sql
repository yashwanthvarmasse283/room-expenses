REVOKE EXECUTE ON FUNCTION public.review_upi_payment_request(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.review_upi_payment_request(uuid, boolean) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.mark_room_reimbursement_paid(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mark_room_reimbursement_paid(uuid, text) TO authenticated;