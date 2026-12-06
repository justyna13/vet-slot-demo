import {
  AppointmentEventType,
  AppointmentStatus,
  PetSex,
  PetSpecies,
  ReminderKind,
  ReminderStatus,
  RoomType,
  UserRole,
} from "../../generated/prisma/enums";
import { hashPassword } from "better-auth/crypto";

import { DEMO_USERS, getDemoPassword, isDemoMode } from "../auth/demo";
import { prisma } from "../db/prisma";
import { dayBeforeSendAt, vaccinationSendAt } from "../reminders/schedule";
import { logger } from "../logger";

const CLINIC_TIMEZONE = "Europe/Warsaw";

const specializations = [
  { id: "seed-specialization-general", code: "general" },
  { id: "seed-specialization-surgery", code: "surgery" },
  { id: "seed-specialization-dentistry", code: "dentistry" },
  { id: "seed-specialization-radiology", code: "radiology" },
  { id: "seed-specialization-dermatology", code: "dermatology" },
] as const;

const doctors = [
  {
    id: "seed-doctor-1",
    displayName: "lek. wet. Aleksandra Nowak",
    specializations: ["general"],
  },
  {
    id: "seed-doctor-2",
    displayName: "lek. wet. Jan Kowalski",
    specializations: ["general", "dermatology"],
  },
  {
    id: "seed-doctor-3",
    displayName: "lek. wet. Maria Zielinska",
    specializations: ["dentistry"],
  },
  {
    id: "seed-doctor-4",
    displayName: "lek. wet. Piotr Wisniewski",
    specializations: ["surgery"],
  },
  {
    id: "seed-doctor-5",
    displayName: "lek. wet. Ewa Kaminska",
    specializations: ["radiology"],
  },
] as const;

const rooms = [
  { id: "seed-room-1", name: "Gabinet 1", type: RoomType.consultation },
  { id: "seed-room-2", name: "Gabinet 2", type: RoomType.consultation },
  { id: "seed-room-3", name: "Sala zabiegowa 1", type: RoomType.procedure },
  { id: "seed-room-4", name: "Sala zabiegowa 2", type: RoomType.procedure },
  { id: "seed-room-5", name: "Pracownia RTG", type: RoomType.xray },
] as const;

const visitTypeSpecs = [
  {
    id: "seed-visit-general",
    code: "general_checkup",
    durationMin: 30,
    bufferMin: 0,
    roomType: RoomType.consultation,
    requiredSpecializationCode: "general",
    priceCents: 15000,
  },
  {
    id: "seed-visit-vaccination",
    code: "vaccination",
    durationMin: 15,
    bufferMin: 0,
    roomType: RoomType.consultation,
    requiredSpecializationCode: "general",
    priceCents: 9000,
  },
  {
    id: "seed-visit-dental",
    code: "dental",
    durationMin: 60,
    bufferMin: 10,
    roomType: RoomType.procedure,
    requiredSpecializationCode: "dentistry",
    priceCents: 42000,
  },
  {
    id: "seed-visit-surgery",
    code: "surgery",
    durationMin: 90,
    bufferMin: 15,
    roomType: RoomType.procedure,
    requiredSpecializationCode: "surgery",
    priceCents: 85000,
  },
  {
    id: "seed-visit-xray",
    code: "xray",
    durationMin: 20,
    bufferMin: 10,
    roomType: RoomType.xray,
    requiredSpecializationCode: "radiology",
    priceCents: 25000,
  },
  {
    id: "seed-visit-follow-up",
    code: "follow_up",
    durationMin: 20,
    bufferMin: 0,
    roomType: RoomType.consultation,
    requiredSpecializationCode: null,
    priceCents: 8000,
  },
  {
    id: "seed-visit-skin",
    code: "skin_exam",
    durationMin: 30,
    bufferMin: 5,
    roomType: RoomType.consultation,
    requiredSpecializationCode: "dermatology",
    priceCents: 18000,
  },
  {
    id: "seed-visit-ultrasound",
    code: "ultrasound",
    durationMin: 30,
    bufferMin: 10,
    roomType: RoomType.procedure,
    requiredSpecializationCode: "radiology",
    priceCents: 30000,
  },
] as const;

const userSpecs = [
  {
    id: "seed-user-admin",
    name: "VetSlot Administrator",
    email: "demo-admin@vetslot.local",
    emailVerified: true,
    role: UserRole.admin,
  },
  {
    id: "seed-user-reception",
    name: "Anna Reception",
    email: "demo-reception@vetslot.local",
    emailVerified: true,
    role: UserRole.reception,
  },
  {
    id: "seed-user-client-1",
    name: "Anna Kowalska",
    email: "anna.kowalska@vetslot.local",
    emailVerified: true,
    role: UserRole.client,
  },
  {
    id: "seed-user-client-2",
    name: "Jan Nowak",
    email: "jan.nowak@vetslot.local",
    emailVerified: true,
    role: UserRole.client,
  },
  {
    id: "seed-user-client-3",
    name: "Maria Zielinska",
    email: "maria.zielinska@vetslot.local",
    emailVerified: false,
    role: UserRole.client,
  },
] as const;

const clientSpecs = [
  {
    id: "seed-profile-1",
    userId: "seed-user-client-1",
    firstName: "Anna",
    lastName: "Kowalska",
    phone: "+48500100200",
    petIds: ["seed-pet-1"],
  },
  {
    id: "seed-profile-2",
    userId: "seed-user-client-2",
    firstName: "Jan",
    lastName: "Nowak",
    phone: "+48500100300",
    petIds: ["seed-pet-2", "seed-pet-3"],
  },
  {
    id: "seed-profile-3",
    userId: "seed-user-client-3",
    firstName: "Maria",
    lastName: "Zielinska",
    phone: "+48500100400",
    petIds: ["seed-pet-4", "seed-pet-5", "seed-pet-6"],
    createdByStaffId: "seed-user-reception",
  },
] as const;

const petSpecs = [
  {
    id: "seed-pet-1",
    clientId: "seed-profile-1",
    name: "Luna",
    species: PetSpecies.dog,
    breed: "Labrador",
    sex: PetSex.female,
  },
  {
    id: "seed-pet-2",
    clientId: "seed-profile-2",
    name: "Milo",
    species: PetSpecies.cat,
    breed: "European shorthair",
    sex: PetSex.male,
  },
  {
    id: "seed-pet-3",
    clientId: "seed-profile-2",
    name: "Figa",
    species: PetSpecies.rabbit,
    breed: null,
    sex: PetSex.female,
  },
  {
    id: "seed-pet-4",
    clientId: "seed-profile-3",
    name: "Puszka",
    species: PetSpecies.cat,
    breed: "European shorthair",
    sex: PetSex.female,
  },
  {
    id: "seed-pet-5",
    clientId: "seed-profile-3",
    name: "Borys",
    species: PetSpecies.dog,
    breed: "Beagle",
    sex: PetSex.male,
  },
  {
    id: "seed-pet-6",
    clientId: "seed-profile-3",
    name: "Kiwi",
    species: PetSpecies.bird,
    breed: null,
    sex: PetSex.unknown,
  },
] as const;

const petOwners = new Map(
  petSpecs.map((pet) => [
    pet.id,
    clientSpecs.find((client) => client.id === pet.clientId)!,
  ]),
);

function utcDateAt(anchor: Date, offsetDays: number, hour = 0, minute = 0) {
  return new Date(
    Date.UTC(
      anchor.getUTCFullYear(),
      anchor.getUTCMonth(),
      anchor.getUTCDate() + offsetDays,
      hour,
      minute,
    ),
  );
}

function timeOfDay(hour: number, minute = 0) {
  return new Date(Date.UTC(1970, 0, 1, hour, minute));
}

function buildAppointments(today: Date) {
  const workdays: { offset: number; date: Date }[] = [];

  for (let offset = -56; offset <= 28; offset += 1) {
    const date = utcDateAt(today, offset);
    const weekday = date.getUTCDay();

    if (weekday !== 0 && weekday !== 6) {
      workdays.push({ offset, date });
    }
  }

  const baseCount = Math.floor(200 / workdays.length);
  const remainder = 200 % workdays.length;
  const appointments = [];
  let appointmentIndex = 0;
  // The one-click demo client stays under the active-visit limit (5) so the
  // booking demo works; their surplus future visits go to other clients'
  // pets (one visit per slot, so no pet overlaps), keeping the calendar full.
  const MAX_DEMO_CLIENT_ACTIVE = 3;
  const isDemoClientPet = (petId: (typeof petSpecs)[number]["id"]) =>
    petOwners.get(petId)!.userId === DEMO_USERS.client.id;
  const otherPets = petSpecs.filter((pet) => !isDemoClientPet(pet.id));
  let demoClientActive = 0;

  for (const [dayIndex, workday] of workdays.entries()) {
    const extraCount =
      Math.floor(((dayIndex + 1) * remainder) / workdays.length) -
      Math.floor((dayIndex * remainder) / workdays.length);
    const dailyCount = baseCount + extraCount;

    for (let slot = 0; slot < dailyCount; slot += 1) {
      const visitType =
        visitTypeSpecs[appointmentIndex % visitTypeSpecs.length];
      const startsAt = utcDateAt(workday.date, 0, 8 + slot * 2);
      const endsAt = new Date(
        startsAt.getTime() + visitType.durationMin * 60_000,
      );
      const occupiedUntil = new Date(
        endsAt.getTime() + visitType.bufferMin * 60_000,
      );
      const status: AppointmentStatus =
        startsAt < today
          ? [
              AppointmentStatus.completed,
              AppointmentStatus.completed,
              AppointmentStatus.cancelled,
              AppointmentStatus.no_show,
            ][appointmentIndex % 4]
          : appointmentIndex % 9 === 0
            ? AppointmentStatus.cancelled
            : AppointmentStatus.confirmed;
      let pet: (typeof petSpecs)[number] =
        petSpecs[(dayIndex * 4 + slot) % petSpecs.length];
      if (
        startsAt >= today &&
        status === AppointmentStatus.confirmed &&
        isDemoClientPet(pet.id)
      ) {
        if (demoClientActive >= MAX_DEMO_CLIENT_ACTIVE) {
          pet = otherPets[(dayIndex + slot) % otherPets.length];
        } else {
          demoClientActive += 1;
        }
      }
      const client = petOwners.get(pet.id)!;
      const createdById =
        appointmentIndex % 3 === 0 ? "seed-user-reception" : client.userId;
      const eligibleDoctors = doctors.filter(
        (doctor) =>
          visitType.requiredSpecializationCode === null ||
          doctor.specializations.some(
            (specialization) =>
              specialization === visitType.requiredSpecializationCode,
          ),
      );
      const suitableRooms = rooms.filter(
        (room) => room.type === visitType.roomType,
      );

      appointments.push({
        id: `seed-appointment-${String(appointmentIndex + 1).padStart(3, "0")}`,
        clientId: client.id,
        petId: pet.id,
        visitTypeId: visitType.id,
        doctorId:
          eligibleDoctors[(dayIndex + slot) % eligibleDoctors.length].id,
        roomId: suitableRooms[slot % suitableRooms.length].id,
        startsAt,
        endsAt,
        occupiedUntil,
        status,
        isUrgent: appointmentIndex % 41 === 0,
        reason: appointmentIndex % 5 === 0 ? "Routine check-up" : null,
        staffNote:
          appointmentIndex % 11 === 0
            ? "Seeded staff note for demonstration."
            : null,
        createdById,
        cancelledById:
          status === AppointmentStatus.cancelled ? createdById : null,
        cancelledAt:
          status === AppointmentStatus.cancelled
            ? new Date(startsAt.getTime() - 3_600_000)
            : null,
        cancellationReason:
          status === AppointmentStatus.cancelled
            ? "Client schedule changed."
            : null,
      });

      appointmentIndex += 1;
    }
  }

  return appointments;
}

/**
 * Writes the demo data set (plan 6.4) with upserts, so it can run on an
 * existing database. Used by `pnpm db:seed` and by the demo reset.
 */
export async function seedDatabase() {
  const now = new Date();
  const appointments = buildAppointments(now);
  const vaccinationSpecs = [
    {
      id: "seed-vaccination-1",
      petId: "seed-pet-1",
      vaccineName: "Rabies",
      administeredOffset: -358,
      nextDueOffset: 7,
    },
    {
      id: "seed-vaccination-2",
      petId: "seed-pet-2",
      vaccineName: "FVRCP",
      administeredOffset: -353,
      nextDueOffset: 12,
    },
    {
      id: "seed-vaccination-3",
      petId: "seed-pet-5",
      vaccineName: "DHPP",
      administeredOffset: -350,
      nextDueOffset: 35,
    },
    {
      id: "seed-vaccination-4",
      petId: "seed-pet-3",
      vaccineName: "Myxomatosis",
      administeredOffset: -180,
      nextDueOffset: null,
    },
  ] as const;

  const demoAccounts = isDemoMode()
    ? await Promise.all(
        Object.values(DEMO_USERS).map(async (user) => ({
          id: `seed-account-${user.id}`,
          userId: user.id,
          providerId: "credential",
          accountId: user.id,
          password: await hashPassword(getDemoPassword(user.id)),
        })),
      )
    : [];

  await prisma.$transaction(
    async (transaction) => {
      await transaction.reminder.updateMany({
        where: { id: { startsWith: "seed-reminder-" } },
        data: { status: ReminderStatus.skipped },
      });
      await transaction.appointment.updateMany({
        where: {
          id: { startsWith: "seed-appointment-" },
          status: {
            in: [AppointmentStatus.confirmed, AppointmentStatus.completed],
          },
        },
        data: { status: AppointmentStatus.cancelled },
      });

      await transaction.clinicSettings.upsert({
        where: { id: "singleton" },
        create: {
          id: "singleton",
          name: "VetSlot Demo Clinic",
        },
        update: {
          name: "VetSlot Demo Clinic",
          timezone: CLINIC_TIMEZONE,
          slotStepMin: 15,
          cancellationWindowH: 24,
          bookingHorizonDays: 60,
          minNoticeMin: 120,
          maxActiveAppointments: 5,
        },
      });

      for (const user of userSpecs) {
        await transaction.user.upsert({
          where: { id: user.id },
          create: user,
          update: user,
        });
      }

      // Demo mode only: password accounts for the one-click demo sign-in.
      for (const account of demoAccounts) {
        await transaction.account.upsert({
          where: { id: account.id },
          create: account,
          update: { password: account.password },
        });
      }

      for (const client of clientSpecs) {
        const profileData = {
          userId: client.userId,
          firstName: client.firstName,
          lastName: client.lastName,
          phone: client.phone,
          privacyAcceptedAt: now,
          marketingConsent: client.id === "seed-profile-2",
          createdByStaffId:
            client.id === "seed-profile-3" ? "seed-user-reception" : null,
          consentRecordedById:
            client.id === "seed-profile-3" ? "seed-user-reception" : null,
        };

        await transaction.clientProfile.upsert({
          where: { id: client.id },
          create: { id: client.id, ...profileData },
          update: profileData,
        });
      }

      for (const pet of petSpecs) {
        await transaction.pet.upsert({
          where: { id: pet.id },
          create: pet,
          update: pet,
        });
      }

      for (const specialization of specializations) {
        await transaction.specialization.upsert({
          where: { code: specialization.code },
          create: specialization,
          update: { id: specialization.id },
        });
      }

      for (const doctor of doctors) {
        await transaction.doctor.upsert({
          where: { id: doctor.id },
          create: { id: doctor.id, displayName: doctor.displayName },
          update: { displayName: doctor.displayName, active: true },
        });

        for (const code of doctor.specializations) {
          await transaction.doctorSpecialization.upsert({
            where: {
              doctorId_specializationId: {
                doctorId: doctor.id,
                specializationId: `seed-specialization-${code}`,
              },
            },
            create: {
              doctorId: doctor.id,
              specializationId: `seed-specialization-${code}`,
            },
            update: {},
          });
        }

        for (let weekday = 1; weekday <= 6; weekday += 1) {
          if (weekday === 6) {
            const id = `seed-hours-${doctor.id}-${weekday}-morning`;
            const hours = {
              id,
              doctorId: doctor.id,
              weekday,
              startTime: timeOfDay(9),
              endTime: timeOfDay(14),
            };
            await transaction.workingHours.upsert({
              where: { id },
              create: hours,
              update: hours,
            });
            continue;
          }

          const lunchStartHour =
            12 + Math.floor((doctors.indexOf(doctor) % 4) / 2);
          const lunchStartMinute = doctors.indexOf(doctor) % 2 === 0 ? 0 : 30;
          const lunchStart = timeOfDay(lunchStartHour, lunchStartMinute);
          const lunchEnd = timeOfDay(lunchStartHour + 1, lunchStartMinute);
          const intervals = [
            { startTime: timeOfDay(8), endTime: lunchStart },
            { startTime: lunchEnd, endTime: timeOfDay(18) },
          ];

          for (const [intervalIndex, interval] of intervals.entries()) {
            const id = `seed-hours-${doctor.id}-${weekday}-${intervalIndex}`;
            const hours = { id, doctorId: doctor.id, weekday, ...interval };
            await transaction.workingHours.upsert({
              where: { id },
              create: hours,
              update: hours,
            });
          }
        }
      }

      for (const room of rooms) {
        await transaction.room.upsert({
          where: { id: room.id },
          create: room,
          update: room,
        });
      }

      for (const visitType of visitTypeSpecs) {
        const requiredSpecializationId = visitType.requiredSpecializationCode
          ? `seed-specialization-${visitType.requiredSpecializationCode}`
          : null;
        const data = {
          code: visitType.code,
          durationMin: visitType.durationMin,
          bufferMin: visitType.bufferMin,
          roomType: visitType.roomType,
          requiredSpecializationId,
          priceCents: visitType.priceCents,
          active: true,
        };

        await transaction.visitType.upsert({
          where: { code: visitType.code },
          create: { id: visitType.id, ...data },
          update: data,
        });
      }

      const timeOffSpecs = [
        {
          id: "seed-time-off-1",
          doctorId: doctors[0].id,
          startsAt: utcDateAt(now, 10, 9),
          endsAt: utcDateAt(now, 10, 13),
          reason: "Continuing education",
        },
        {
          id: "seed-time-off-2",
          doctorId: doctors[3].id,
          startsAt: utcDateAt(now, 18, 8),
          endsAt: utcDateAt(now, 18, 12),
          reason: "Annual leave",
        },
        {
          id: "seed-time-off-3",
          doctorId: doctors[4].id,
          startsAt: utcDateAt(now, -12, 13),
          endsAt: utcDateAt(now, -12, 17),
          reason: "Annual leave",
        },
      ];

      for (const timeOff of timeOffSpecs) {
        await transaction.doctorTimeOff.upsert({
          where: { id: timeOff.id },
          create: timeOff,
          update: timeOff,
        });
      }

      const blockSpecs = [
        {
          id: "seed-room-block-1",
          roomId: rooms[1].id,
          startsAt: utcDateAt(now, 8, 8),
          endsAt: utcDateAt(now, 8, 11),
          reason: "Equipment maintenance",
        },
        {
          id: "seed-room-block-2",
          roomId: rooms[4].id,
          startsAt: utcDateAt(now, 16, 12),
          endsAt: utcDateAt(now, 16, 15),
          reason: "Scheduled calibration",
        },
      ];

      for (const block of blockSpecs) {
        await transaction.roomBlock.upsert({
          where: { id: block.id },
          create: block,
          update: block,
        });
      }

      for (const vaccination of vaccinationSpecs) {
        const vaccinationData = {
          petId: vaccination.petId,
          vaccineName: vaccination.vaccineName,
          administeredOn: utcDateAt(now, vaccination.administeredOffset),
          nextDueOn:
            vaccination.nextDueOffset === null
              ? null
              : utcDateAt(now, vaccination.nextDueOffset),
          createdById: "seed-user-reception",
        };

        await transaction.vaccination.upsert({
          where: { id: vaccination.id },
          create: { id: vaccination.id, ...vaccinationData },
          update: vaccinationData,
        });
      }

      for (const appointment of appointments) {
        await transaction.appointment.upsert({
          where: { id: appointment.id },
          create: appointment,
          update: appointment,
        });

        const eventData = {
          appointmentId: appointment.id,
          actorId: appointment.createdById,
          type: AppointmentEventType.created,
          after: {
            startsAt: appointment.startsAt.toISOString(),
            endsAt: appointment.endsAt.toISOString(),
            status: appointment.status,
          },
        };

        await transaction.appointmentEvent.upsert({
          where: { id: `seed-event-${appointment.id}` },
          create: { id: `seed-event-${appointment.id}`, ...eventData },
          update: eventData,
        });

        if (appointment.status !== AppointmentStatus.confirmed) {
          continue;
        }

        const clientEmail = userSpecs.find(
          (user) =>
            user.id ===
            clientSpecs.find((client) => client.id === appointment.clientId)
              ?.userId,
        )!.email;
        const confirmationReminder = {
          kind: ReminderKind.booking_confirmation,
          appointmentId: appointment.id,
          vaccinationId: null,
          toEmail: clientEmail,
          sendAt: now,
          sentAt: now,
          status: ReminderStatus.sent,
          attempts: 1,
        };

        await transaction.reminder.upsert({
          where: {
            kind_appointmentId: {
              kind: ReminderKind.booking_confirmation,
              appointmentId: appointment.id,
            },
          },
          create: {
            id: `seed-reminder-confirmation-${appointment.id}`,
            ...confirmationReminder,
          },
          update: confirmationReminder,
        });

        // 18:00 clinic time on the local day before (plan 7.7).
        const sendAt = new Date(
          dayBeforeSendAt(appointment.startsAt.getTime(), CLINIC_TIMEZONE),
        );
        const dayBeforeReminder = {
          kind: ReminderKind.appointment_day_before,
          appointmentId: appointment.id,
          vaccinationId: null,
          toEmail: clientEmail,
          sendAt,
          sentAt: null,
          status:
            sendAt > now ? ReminderStatus.pending : ReminderStatus.skipped,
          attempts: 0,
        };

        await transaction.reminder.upsert({
          where: {
            kind_appointmentId: {
              kind: ReminderKind.appointment_day_before,
              appointmentId: appointment.id,
            },
          },
          create: {
            id: `seed-reminder-day-before-${appointment.id}`,
            ...dayBeforeReminder,
          },
          update: dayBeforeReminder,
        });
      }

      for (const vaccination of vaccinationSpecs) {
        if (vaccination.nextDueOffset === null) {
          continue;
        }

        const petOwner = petOwners.get(vaccination.petId)!;
        const clientUser = userSpecs.find(
          (user) => user.id === petOwner.userId,
        )!;
        const dueDate = utcDateAt(now, vaccination.nextDueOffset);
        // 09:00 clinic time seven calendar days before the due date (plan 7.7).
        const sendAt = new Date(
          vaccinationSendAt(
            dueDate.toISOString().slice(0, 10),
            CLINIC_TIMEZONE,
          ),
        );
        const reminderData = {
          kind: ReminderKind.vaccination_due,
          appointmentId: null,
          vaccinationId: vaccination.id,
          toEmail: clientUser.email,
          sendAt,
          sentAt: null,
          status:
            sendAt > now ? ReminderStatus.pending : ReminderStatus.skipped,
          attempts: 0,
        };

        await transaction.reminder.upsert({
          where: {
            kind_vaccinationId: {
              kind: ReminderKind.vaccination_due,
              vaccinationId: vaccination.id,
            },
          },
          create: {
            id: `seed-reminder-vaccination-${vaccination.id}`,
            ...reminderData,
          },
          update: reminderData,
        });
      }

      await transaction.auditLog.createMany({
        data: [
          {
            id: "seed-audit-initial",
            actorId: "seed-user-admin",
            action: "clinic.seeded",
            entity: "clinic_settings",
            entityId: "singleton",
            metadata: { source: "demo-seed" },
          },
          {
            id: "seed-audit-staff-client",
            actorId: "seed-user-reception",
            action: "client.created_by_staff",
            entity: "client_profiles",
            entityId: "seed-profile-3",
            metadata: { source: "demo-seed" },
          },
        ],
        skipDuplicates: true,
      });
    },
    { maxWait: 10_000, timeout: 60_000 },
  );

  logger.info(
    {
      appointments: appointments.length,
      clients: clientSpecs.length,
      doctors: doctors.length,
      pets: petSpecs.length,
      rooms: rooms.length,
      visitTypes: visitTypeSpecs.length,
    },
    "Database seed completed",
  );
}
