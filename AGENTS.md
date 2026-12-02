# Project architecture rules

- Route every UPI payment and repayment through the shared transfer dialog and require a reference number before writing a ledger record, because external UPI apps cannot confirm transfers back to this app.