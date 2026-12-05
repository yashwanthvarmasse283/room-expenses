# Project architecture rules

- Route every UPI payment and repayment through the shared transfer dialog and require a reference number before writing a ledger record, because external UPI apps cannot confirm transfers back to this app.
- Link expense-originated reimbursements to their room expense with an optional expense_id and complete payouts only through the existing reference-gated reimbursement RPC, preventing duplicate payouts and direct ledger writes.