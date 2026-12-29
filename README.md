# Doctor Channeling & Complete Clinic Management Platform

Multi-tenant, multi-branch-ready Clinic Management System (CMS) built as a modular monolith:
- **Backend (`apps/api`)**: NestJS + TypeScript + Prisma + PostgreSQL + Socket.IO
- **Frontend (`apps/web`)**: Next.js (App Router) + React + TypeScript + Tailwind CSS
- **Shared (`packages/shared`)**: Shared domain enums, arrival-aware queue sorting, and dynamic ETA helpers

## Key Business Rules Implemented

1. **Simple Per-Doctor-Session Queue Numbers (`1, 2, 3...`)**: Each doctor's session (e.g., Morning vs Evening) has its own independent sequential queue counter.
2. **QR Arrival Check-In & Fair Priority**:
   - Online / advance bookings receive a queue number (e.g. `#4`) and a unique `qrToken` with status `BOOKED` (not yet arrived).
   - Walk-in patients receive the next sequential number (e.g. `#10`) and are immediately marked `WAITING`.
   - When the doctor calls the next patient, only physically arrived (`WAITING`) patients are eligible — so unarrived `#4` never blocks arrived walk-in `#10`.
   - When `#4` arrives later and scans their QR code at reception, `#4` becomes `WAITING` and automatically receives priority ahead of `#11`, `#12`, etc.
3. **Authorized Reordering with Audit Trail**: Receptionists/managers can manually reorder waiting entries (`PATCH /api/queue/:id/reorder`), logged in `AuditLog`.
4. **Separate Doctor Fee vs Clinic Service Income**: Every payment is immutable and split via `PaymentAllocation` (`DOCTOR_FEE`, `CLINIC_SERVICE_CHARGE`), with refunds recorded as separate `Refund` reversals and per-doctor configurable settlement frequencies (`DAILY`, `WEEKLY`, `MONTHLY`).
5. **Privacy-Safe Waiting Room TV (`/tv`)**: Displays only doctor names, current queue numbers, next arrived numbers, and delay notices — never patient names or phone numbers.

## Quick Start (Cloud PostgreSQL — Supabase / Neon)

1. Copy `.env.example` to `apps/api/.env` and set your cloud PostgreSQL `DATABASE_URL` and `DIRECT_URL`.
2. Push schema and seed initial data:
   ```bash
   npm run prisma:generate
   npm run prisma:push
   npm run prisma:seed
   ```
3. Start the backend and frontend in separate terminals:
   ```bash
   npm run dev:api
   npm run dev:web
   ```
4. Open:
   - Patient Online Booking: `http://localhost:3000`
   - Staff / Doctor / Owner Login: `http://localhost:3000/login`
   - Waiting Room TV Display: `http://localhost:3000/tv`

### Seeded Demo Logins (Password: `Admin@123`)
- **Super Admin**: `superadmin@cms.lk`
- **Clinic Owner**: `owner@lankacare.lk`
- **Receptionist**: `reception@lankacare.lk`
- **Doctor**: `pereira@lankacare.lk`

