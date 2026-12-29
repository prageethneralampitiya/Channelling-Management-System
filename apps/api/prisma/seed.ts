import { PrismaClient, RoleCode, SettlementFrequency, OnlinePaymentPolicy } from '@prisma/client';
import * as bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

async function main() {
  console.log('Seeding Clinic Channeling Management Platform...');

  // 1. Seed Roles
  const roleDefs: { code: RoleCode; name: string; description: string }[] = [
    { code: RoleCode.SUPER_ADMIN, name: 'Super Admin', description: 'Manage entire SaaS platform & clinic tenants' },
    { code: RoleCode.CLINIC_OWNER, name: 'Clinic Owner', description: 'Manage clinic, branches, finances and users' },
    { code: RoleCode.BRANCH_MANAGER, name: 'Branch Manager', description: 'Manage assigned clinic branch' },
    { code: RoleCode.RECEPTIONIST, name: 'Receptionist', description: 'Patients, bookings, QR check-in, queue and payments' },
    { code: RoleCode.CASHIER, name: 'Cashier', description: 'Payments, receipts and refunds' },
    { code: RoleCode.DOCTOR, name: 'Doctor', description: 'Own patients, sessions and live queue' },
    { code: RoleCode.ACCOUNTANT, name: 'Accountant', description: 'Financial reports and doctor settlements' },
    { code: RoleCode.PATIENT, name: 'Patient', description: 'Own bookings and appointment details' },
  ];

  const roles = new Map<RoleCode, string>();
  for (const r of roleDefs) {
    const role = await prisma.role.upsert({
      where: { code: r.code },
      update: { name: r.name, description: r.description },
      create: r,
    });
    roles.set(r.code, role.id);
  }

  // 2. Seed Core Permissions
  const permissionDefs = [
    { code: 'tenants.manage', module: 'tenants', description: 'Manage clinic tenants' },
    { code: 'branches.manage', module: 'branches', description: 'Create and edit clinic branches' },
    { code: 'doctors.manage', module: 'doctors', description: 'Manage doctor profiles and schedules' },
    { code: 'sessions.manage', module: 'sessions', description: 'Activate, pause, delay or close sessions' },
    { code: 'patients.manage', module: 'patients', description: 'Register and search patients' },
    { code: 'appointments.manage', module: 'appointments', description: 'Create and cancel bookings' },
    { code: 'queue.operate', module: 'queue', description: 'Call, start, complete, skip, check-in queue' },
    { code: 'queue.reorder', module: 'queue', description: 'Manually reorder queue with audit log' },
    { code: 'payments.collect', module: 'payments', description: 'Record payments and print receipts' },
    { code: 'payments.refund', module: 'payments', description: 'Issue payment refunds' },
    { code: 'settlements.manage', module: 'payments', description: 'Manage doctor settlements' },
    { code: 'reports.view', module: 'reports', description: 'View financial and operational reports' },
  ];

  const permissions = new Map<string, string>();
  for (const p of permissionDefs) {
    const perm = await prisma.permission.upsert({
      where: { code: p.code },
      update: { module: p.module, description: p.description },
      create: p,
    });
    permissions.set(p.code, perm.id);
  }

  // Link core permissions to roles
  const rolePermissionMap: Partial<Record<RoleCode, string[]>> = {
    [RoleCode.SUPER_ADMIN]: permissionDefs.map((p) => p.code),
    [RoleCode.CLINIC_OWNER]: permissionDefs.filter((p) => p.code !== 'tenants.manage').map((p) => p.code),
    [RoleCode.BRANCH_MANAGER]: [
      'branches.manage',
      'doctors.manage',
      'sessions.manage',
      'patients.manage',
      'appointments.manage',
      'queue.operate',
      'queue.reorder',
      'payments.collect',
      'payments.refund',
      'reports.view',
    ],
    [RoleCode.RECEPTIONIST]: [
      'sessions.manage',
      'patients.manage',
      'appointments.manage',
      'queue.operate',
      'queue.reorder',
      'payments.collect',
    ],
    [RoleCode.CASHIER]: ['payments.collect', 'payments.refund', 'reports.view'],
    [RoleCode.DOCTOR]: ['sessions.manage', 'queue.operate'],
    [RoleCode.ACCOUNTANT]: ['settlements.manage', 'reports.view'],
  };

  for (const [roleCode, permCodes] of Object.entries(rolePermissionMap)) {
    const roleId = roles.get(roleCode as RoleCode);
    if (!roleId || !permCodes) continue;
    for (const code of permCodes) {
      const permissionId = permissions.get(code);
      if (!permissionId) continue;
      await prisma.rolePermission.upsert({
        where: { roleId_permissionId: { roleId, permissionId } },
        update: {},
        create: { roleId, permissionId },
      });
    }
  }

  // 3. Seed Initial Tenant (Clinic) & Main Branch
  const tenant = await prisma.tenant.upsert({
    where: { slug: 'lanka-care-medical' },
    update: {},
    create: {
      name: 'Lanka Care Medical Centre',
      slug: 'lanka-care-medical',
      phone: '+94 11 234 5678',
      email: 'info@lankacare.lk',
      address: '125 Galle Road, Colombo 03, Sri Lanka',
      currency: 'LKR',
      timezone: 'Asia/Colombo',
      planCode: 'SINGLE_CLINIC',
    },
  });

  const mainBranch = await prisma.branch.upsert({
    where: { tenantId_code: { tenantId: tenant.id, code: 'MAIN' } },
    update: {},
    create: {
      tenantId: tenant.id,
      name: 'Main Clinic - Colombo 03',
      code: 'MAIN',
      address: '125 Galle Road, Colombo 03',
      phone: '+94 11 234 5678',
      defaultServiceCharge: 500,
      receiptHeader: 'LANKA CARE MEDICAL CENTRE\n125 Galle Road, Colombo 03',
      receiptFooter: 'Please scan your QR at reception upon arrival. Thank you!',
    },
  });

  // 4. Seed Default Accounts (Password: Admin@123)
  const passwordHash = await bcrypt.hash('Admin@123', 10);

  const seedUser = async (email: string, fullName: string, roleCode: RoleCode, isPlatform = false) => {
    const user = await prisma.user.upsert({
      where: { email },
      update: {},
      create: {
        tenantId: isPlatform ? null : tenant.id,
        email,
        fullName,
        passwordHash,
      },
    });
    const roleId = roles.get(roleCode)!;
    const existing = await prisma.userRole.findFirst({
      where: { userId: user.id, roleId, branchId: isPlatform ? null : mainBranch.id },
    });
    if (!existing) {
      await prisma.userRole.create({
        data: {
          userId: user.id,
          roleId,
          branchId: isPlatform ? null : mainBranch.id,
        },
      });
    }
    return user;
  };

  await seedUser('superadmin@cms.lk', 'Platform Super Admin', RoleCode.SUPER_ADMIN, true);
  await seedUser('owner@lankacare.lk', 'Dr. Nimal Silva (Owner)', RoleCode.CLINIC_OWNER);
  await seedUser('reception@lankacare.lk', 'Kavindi Perera (Reception)', RoleCode.RECEPTIONIST);
  const doctorUser1 = await seedUser('pereira@lankacare.lk', 'Dr. ABC Pereira', RoleCode.DOCTOR);

  // 5. Seed Specialties & Doctors
  const physicianSpec = await prisma.specialty.upsert({
    where: { tenantId_name: { tenantId: tenant.id, name: 'Consultant Physician' } },
    update: {},
    create: { tenantId: tenant.id, name: 'Consultant Physician' },
  });

  const pediatricSpec = await prisma.specialty.upsert({
    where: { tenantId_name: { tenantId: tenant.id, name: 'Pediatrician' } },
    update: {},
    create: { tenantId: tenant.id, name: 'Pediatrician' },
  });

  const drPereira = await prisma.doctor.upsert({
    where: { userId: doctorUser1.id },
    update: {},
    create: {
      tenantId: tenant.id,
      userId: doctorUser1.id,
      fullName: 'Dr. ABC Pereira',
      slmcNumber: 'SLMC-24512',
      mobile: '+94 77 111 2233',
      email: 'pereira@lankacare.lk',
      defaultDoctorFee: 2500,
      defaultClinicFee: 500,
      avgConsultationMins: 5,
      settlementFrequency: SettlementFrequency.WEEKLY,
    },
  });

  let drFernando = await prisma.doctor.findFirst({
    where: { tenantId: tenant.id, slmcNumber: 'SLMC-31098' },
  });
  if (!drFernando) {
    drFernando = await prisma.doctor.create({
      data: {
        tenantId: tenant.id,
        fullName: 'Dr. S. Fernando',
        slmcNumber: 'SLMC-31098',
        mobile: '+94 77 444 5566',
        defaultDoctorFee: 3000,
        defaultClinicFee: 500,
        avgConsultationMins: 6,
        settlementFrequency: SettlementFrequency.MONTHLY,
      },
    });
  } else if (drFernando.userId) {
    drFernando = await prisma.doctor.update({
      where: { id: drFernando.id },
      data: { userId: null },
    });
  }

  await prisma.doctorSpecialty.upsert({
    where: { doctorId_specialtyId: { doctorId: drPereira.id, specialtyId: physicianSpec.id } },
    update: {},
    create: { doctorId: drPereira.id, specialtyId: physicianSpec.id },
  });
  await prisma.doctorSpecialty.upsert({
    where: { doctorId_specialtyId: { doctorId: drFernando.id, specialtyId: pediatricSpec.id } },
    update: {},
    create: { doctorId: drFernando.id, specialtyId: pediatricSpec.id },
  });

  await prisma.doctorBranch.upsert({
    where: { doctorId_branchId: { doctorId: drPereira.id, branchId: mainBranch.id } },
    update: {},
    create: { doctorId: drPereira.id, branchId: mainBranch.id },
  });
  await prisma.doctorBranch.upsert({
    where: { doctorId_branchId: { doctorId: drFernando.id, branchId: mainBranch.id } },
    update: {},
    create: { doctorId: drFernando.id, branchId: mainBranch.id },
  });

  // 6. Seed Today's Sample Sessions (if none exist)
  const now = new Date();
  const todayLocal = new Date(now);
  todayLocal.setHours(0, 0, 0, 0);
  const today = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));

  const existingSession = await prisma.doctorSession.findFirst({
    where: { tenantId: tenant.id, doctorId: drPereira.id, sessionDate: today },
  });

  if (!existingSession) {
    const start1 = new Date(todayLocal);
    start1.setHours(17, 0, 0, 0);
    const exp1 = new Date(todayLocal);
    exp1.setHours(17, 15, 0, 0);
    const end1 = new Date(todayLocal);
    end1.setHours(20, 0, 0, 0);

    await prisma.doctorSession.createMany({
      data: [
        {
          tenantId: tenant.id,
          branchId: mainBranch.id,
          doctorId: drPereira.id,
          label: 'Evening Session',
          sessionDate: today,
          arrivalTime: start1,
          expectedStartTime: exp1,
          sessionEndTime: end1,
          avgConsultationMins: 5,
          maxPatients: 30,
          onlinePaymentPolicy: OnlinePaymentPolicy.PAY_AT_RECEPTION,
        },
        {
          tenantId: tenant.id,
          branchId: mainBranch.id,
          doctorId: drFernando.id,
          label: 'Evening Session',
          sessionDate: today,
          arrivalTime: start1,
          expectedStartTime: exp1,
          sessionEndTime: end1,
          avgConsultationMins: 6,
          maxPatients: 25,
          onlinePaymentPolicy: OnlinePaymentPolicy.PAY_AT_RECEPTION,
        },
      ],
    });
  }

  // 7. Seed sample weekly recurring schedules (if none exist)
  const existingScheduleCount = await prisma.doctorSchedule.count({ where: { tenantId: tenant.id } });
  if (existingScheduleCount === 0) {
    await prisma.doctorSchedule.createMany({
      data: [
        {
          tenantId: tenant.id,
          branchId: mainBranch.id,
          doctorId: drPereira.id,
          dayOfWeek: 1, // Monday
          label: 'Evening Session',
          arrivalTime: '17:00',
          expectedStartTime: '17:15',
          sessionEndTime: '20:00',
          avgConsultationMins: 5,
          maxPatients: 30,
          onlinePaymentPolicy: OnlinePaymentPolicy.PAY_AT_RECEPTION,
        },
        {
          tenantId: tenant.id,
          branchId: mainBranch.id,
          doctorId: drPereira.id,
          dayOfWeek: 3, // Wednesday
          label: 'Evening Session',
          arrivalTime: '17:00',
          expectedStartTime: '17:15',
          sessionEndTime: '20:00',
          avgConsultationMins: 5,
          maxPatients: 30,
          onlinePaymentPolicy: OnlinePaymentPolicy.PAY_AT_RECEPTION,
        },
        {
          tenantId: tenant.id,
          branchId: mainBranch.id,
          doctorId: drFernando.id,
          dayOfWeek: 2, // Tuesday
          label: 'Evening Session',
          arrivalTime: '17:00',
          expectedStartTime: '17:15',
          sessionEndTime: '20:00',
          avgConsultationMins: 6,
          maxPatients: 25,
          onlinePaymentPolicy: OnlinePaymentPolicy.PAY_AT_RECEPTION,
        },
      ],
    });
  }

  console.log('Seed completed successfully!');
  console.log('Demo logins (Password: Admin@123):');
  console.log('  Super Admin : superadmin@cms.lk');
  console.log('  Owner       : owner@lankacare.lk');
  console.log('  Reception   : reception@lankacare.lk');
  console.log('  Doctor      : pereira@lankacare.lk');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

