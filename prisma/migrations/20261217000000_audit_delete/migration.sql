-- An Admin can delete a customer, supplier or account that was never used; the audit log records it.
ALTER TYPE "AuditAction" ADD VALUE 'DELETE';
