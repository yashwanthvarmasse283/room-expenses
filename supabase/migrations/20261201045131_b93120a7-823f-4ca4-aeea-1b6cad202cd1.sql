ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS upi_id text;

DROP POLICY IF EXISTS "Users can mark own contributions" ON public.monthly_contributions;
DROP POLICY IF EXISTS "Users can update own contributions" ON public.monthly_contributions;
DROP POLICY IF EXISTS "Users can add purse transactions" ON public.purse_transactions;

CREATE TABLE public.upi_payment_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  member_name text NOT NULL,
  payment_type text NOT NULL CHECK (payment_type IN ('contribution', 'purse_topup')),
  amount numeric NOT NULL CHECK (amount > 0),
  year integer,
  month integer,
  term integer,
  reference_number text NOT NULL CHECK (length(btrim(reference_number)) BETWEEN 6 AND 64),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  created_at timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz,
  reviewed_by uuid,
  CONSTRAINT upi_payment_requests_term_check CHECK (term IS NULL OR term BETWEEN 1 AND 3),
  CONSTRAINT upi_payment_requests_month_check CHECK (month IS NULL OR month BETWEEN 1 AND 12),
  CONSTRAINT upi_payment_requests_context_check CHECK (
    (payment_type = 'contribution' AND year IS NOT NULL AND month IS NOT NULL AND term IS NOT NULL)
    OR (payment_type = 'purse_topup' AND year IS NULL AND month IS NULL AND term IS NULL)
  ),
  CONSTRAINT upi_payment_requests_unique_reference UNIQUE (admin_id, reference_number)
);
GRANT SELECT, INSERT ON public.upi_payment_requests TO authenticated;
GRANT ALL ON public.upi_payment_requests TO service_role;
ALTER TABLE public.upi_payment_requests ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members and admins view their payment requests" ON public.upi_payment_requests
  FOR SELECT TO authenticated
  USING (
    (public.has_role(auth.uid(), 'admin') AND admin_id = public.get_my_profile_id())
    OR (
      user_id = auth.uid()
      AND (
        (public.has_role(auth.uid(), 'user') AND admin_id = public.get_my_admin_id()
          AND EXISTS (SELECT 1 FROM public.profiles p WHERE p.user_id = auth.uid() AND p.approved = true))
        OR (public.has_role(auth.uid(), 'admin') AND admin_id = public.get_my_profile_id())
      )
    )
  );
CREATE POLICY "Members submit their own payment requests" ON public.upi_payment_requests
  FOR INSERT TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    AND (
      (public.has_role(auth.uid(), 'user') AND admin_id = public.get_my_admin_id()
        AND EXISTS (SELECT 1 FROM public.profiles p WHERE p.user_id = auth.uid() AND p.approved = true))
      OR (public.has_role(auth.uid(), 'admin') AND admin_id = public.get_my_profile_id())
    )
    AND status = 'pending'
    AND reviewed_at IS NULL
    AND reviewed_by IS NULL
  );

CREATE TABLE public.room_reimbursements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  recipient_profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  description text NOT NULL CHECK (length(btrim(description)) > 0),
  amount numeric NOT NULL CHECK (amount > 0),
  expense_date date NOT NULL DEFAULT CURRENT_DATE,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid', 'rejected')),
  payment_reference text,
  created_at timestamptz NOT NULL DEFAULT now(),
  paid_at timestamptz,
  reviewed_by uuid,
  CONSTRAINT room_reimbursements_unique_reference UNIQUE (admin_id, payment_reference)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.room_reimbursements TO authenticated;
GRANT ALL ON public.room_reimbursements TO service_role;
ALTER TABLE public.room_reimbursements ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Admins manage room reimbursements" ON public.room_reimbursements
  FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin') AND admin_id = public.get_my_profile_id())
  WITH CHECK (public.has_role(auth.uid(), 'admin') AND admin_id = public.get_my_profile_id());
CREATE POLICY "Members view their own reimbursements" ON public.room_reimbursements
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = recipient_profile_id
        AND p.user_id = auth.uid()
        AND p.admin_id = room_reimbursements.admin_id
        AND p.approved = true
    )
  );
CREATE POLICY "Members submit their own reimbursement requests" ON public.room_reimbursements
  FOR INSERT TO authenticated
  WITH CHECK (
    status = 'pending'
    AND payment_reference IS NULL
    AND paid_at IS NULL
    AND recipient_profile_id = public.get_my_profile_id()
    AND admin_id = public.get_my_admin_id()
    AND public.has_role(auth.uid(), 'user')
    AND EXISTS (SELECT 1 FROM public.profiles p WHERE p.user_id = auth.uid() AND p.approved = true)
  );

CREATE OR REPLACE FUNCTION public.review_upi_payment_request(_request_id uuid, _approve boolean)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_request public.upi_payment_requests%ROWTYPE;
  v_existing_id uuid;
  v_existing_paid numeric;
  v_expected numeric;
  v_new_paid numeric;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Only the room admin can review payment requests' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_request
  FROM public.upi_payment_requests
  WHERE id = _request_id AND admin_id = public.get_my_profile_id()
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Payment request not found';
  END IF;
  IF v_request.status <> 'pending' THEN
    RAISE EXCEPTION 'This payment request has already been reviewed';
  END IF;

  IF _approve THEN
    IF v_request.payment_type = 'contribution' THEN
      SELECT COALESCE(cl.amount, 500) INTO v_expected
      FROM (SELECT 1) seed
      LEFT JOIN public.contribution_limits cl
        ON cl.admin_id = v_request.admin_id
       AND cl.user_id = v_request.user_id
       AND cl.term = v_request.term;

      SELECT id, amount_paid INTO v_existing_id, v_existing_paid
      FROM public.monthly_contributions
      WHERE admin_id = v_request.admin_id
        AND user_id = v_request.user_id
        AND year = v_request.year
        AND month = v_request.month
        AND term = v_request.term
      FOR UPDATE;

      v_existing_paid := COALESCE(v_existing_paid, 0);
      IF v_existing_paid + v_request.amount > v_expected THEN
        RAISE EXCEPTION 'This payment exceeds the remaining contribution amount of ₹%', GREATEST(0, v_expected - v_existing_paid);
      END IF;
      v_new_paid := v_existing_paid + v_request.amount;

      IF v_existing_id IS NULL THEN
        INSERT INTO public.monthly_contributions (
          admin_id, user_id, user_name, year, month, term, paid, paid_at,
          marked_by, amount_paid, expected_amount
        ) VALUES (
          v_request.admin_id, v_request.user_id, v_request.member_name,
          v_request.year, v_request.month, v_request.term,
          v_new_paid >= v_expected,
          CASE WHEN v_new_paid >= v_expected THEN now() ELSE NULL END,
          auth.uid(), v_new_paid, v_expected
        );
      ELSE
        UPDATE public.monthly_contributions
        SET amount_paid = v_new_paid,
            expected_amount = v_expected,
            paid = v_new_paid >= v_expected,
            paid_at = CASE WHEN v_new_paid >= v_expected THEN now() ELSE NULL END,
            marked_by = auth.uid(),
            updated_at = now()
        WHERE id = v_existing_id;
      END IF;
    ELSE
      INSERT INTO public.purse_transactions (admin_id, type, amount, date, description)
      VALUES (
        v_request.admin_id, 'inflow', v_request.amount, CURRENT_DATE,
        v_request.member_name || ' - UPI purse top-up · Ref ' || v_request.reference_number
      );
    END IF;
    UPDATE public.upi_payment_requests
    SET status = 'approved', reviewed_at = now(), reviewed_by = auth.uid()
    WHERE id = v_request.id;
  ELSE
    UPDATE public.upi_payment_requests
    SET status = 'rejected', reviewed_at = now(), reviewed_by = auth.uid()
    WHERE id = v_request.id;
  END IF;
END;
$function$;
GRANT EXECUTE ON FUNCTION public.review_upi_payment_request(uuid, boolean) TO authenticated;

CREATE OR REPLACE FUNCTION public.mark_room_reimbursement_paid(_reimbursement_id uuid, _reference text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_request public.room_reimbursements%ROWTYPE;
  v_recipient_name text;
  v_reference text := btrim(_reference);
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Only the room admin can confirm a repayment' USING ERRCODE = '42501';
  END IF;
  IF length(v_reference) < 6 OR length(v_reference) > 64 THEN
    RAISE EXCEPTION 'Enter a valid UPI reference number';
  END IF;

  SELECT * INTO v_request
  FROM public.room_reimbursements
  WHERE id = _reimbursement_id AND admin_id = public.get_my_profile_id()
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Repayment request not found';
  END IF;
  IF v_request.status <> 'pending' THEN
    RAISE EXCEPTION 'This repayment request has already been reviewed';
  END IF;

  SELECT name INTO v_recipient_name
  FROM public.profiles
  WHERE id = v_request.recipient_profile_id AND admin_id = v_request.admin_id;
  IF v_recipient_name IS NULL THEN
    RAISE EXCEPTION 'The member is no longer in this room';
  END IF;

  UPDATE public.room_reimbursements
  SET status = 'paid', payment_reference = v_reference, paid_at = now(), reviewed_by = auth.uid()
  WHERE id = v_request.id;

  INSERT INTO public.purse_transactions (admin_id, type, amount, date, description)
  VALUES (
    v_request.admin_id, 'outflow', v_request.amount, CURRENT_DATE,
    'Reimbursement to ' || v_recipient_name || ': ' || v_request.description || ' · Ref ' || v_reference
  );
END;
$function$;
GRANT EXECUTE ON FUNCTION public.mark_room_reimbursement_paid(uuid, text) TO authenticated;

ALTER PUBLICATION supabase_realtime ADD TABLE public.upi_payment_requests;
ALTER PUBLICATION supabase_realtime ADD TABLE public.room_reimbursements;