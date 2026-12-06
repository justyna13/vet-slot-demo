# Personal data in VetSlot

> This is a portfolio demo. The notes describe how the software handles personal data; they are not legal advice. In a real deployment the clinic is the data controller and the operator of this software acts as its processor; the legal basis and retention periods must be set by the clinic.

## What is stored

| Data                                                                                                                         | Where                                            | Purpose                                             | Who can see it                                            |
| ---------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ | --------------------------------------------------- | --------------------------------------------------------- |
| Name, e-mail, password hash, e-mail verified flag, role, two-factor secret, ban state                                        | `user`, `account`, `two_factor` (Better Auth)    | Sign-in and account security                        | The user; admins see name, e-mail, role and ban state     |
| First and last name, phone, privacy acceptance time, marketing consent, who created the account and who recorded the consent | `client_profiles`                                | Booking and contacting the client; proof of consent | The client; reception and admins                          |
| Pets: name, species, breed, sex, birth date, notes                                                                           | `pets`                                           | Booking and the visit history                       | The owner; reception and admins                           |
| Visits: time, doctor, room, status, reason given by the client, staff note                                                   | `appointments`, `appointment_events`             | Running the calendar and the visit history          | The client (without the staff note); reception and admins |
| Vaccinations: vaccine, dates                                                                                                 | `vaccinations`                                   | History and due-date reminders                      | The owner; reception and admins                           |
| Recipient e-mail of queued e-mails                                                                                           | `reminders`                                      | Sending confirmations and reminders                 | Not shown in the UI                                       |
| Session IP address and user agent                                                                                            | `session`                                        | Session management                                  | Not shown in the UI                                       |
| Actor, IP address, user agent, changed values                                                                                | `audit_log`                                      | Accountability (who did what and when)              | Admins                                                    |
| User id or IP address with a counter                                                                                         | `rate_limits` (shared with Better Auth, ADR-006) | Abuse protection                                    | Not shown in the UI                                       |

Animal medical data is not special-category data under GDPR, but it is linked to the owner and is protected as personal data: only the owner and staff can read it, and staff reads of client and pet records are audited.

## Consent recorded by reception

A person without an account can fill in a paper or tablet form at the clinic. Reception creates the account (plan 7.9) only after ticking that the client gave consent to data processing and that the e-mail address was read back and confirmed. The profile stores `privacy_accepted_at`, `created_by_staff_id` and `consent_recorded_by_id`, and the audit log has a `client.created_by_staff` entry. The paper form itself stays with the clinic.

## Rights of the client

- **Access and portability:** "Download my data" on the profile page returns a JSON file with the profile, pets, visits and vaccinations of the signed-in client (`GET /api/v1/me/data-export`, audited as `client.data_exported`).
- **Erasure:** account deletion anonymises instead of deleting rows, so the visit history of the clinic stays consistent: names become placeholders, phone and marketing consent are cleared, the e-mail becomes `deleted+<id>@invalid`, sessions, linked accounts and two-factor data are removed, the account is banned, every queued e-mail of the client loses its address (pending ones are skipped) and upcoming visits are cancelled (ADR-017). An integration test checks that no original name, phone or e-mail remains.
- **Rectification:** clients edit their profile and pets; reception can correct pet data.

## Retention

Visits, pets and vaccinations of an anonymised client are kept as the clinic's treatment history. How long such records must be kept depends on the clinic's legal obligations; the demo does not set a period and deletes nothing automatically. Audit entries are append-only and are only removed by the demo reset.

## Backups

Production uses Neon. Neon's point-in-time restore keeps a limited history window, which on the free plan is short (6 hours and 1 GB of changes per Neon's documentation as of 2026-12; check the current limits before relying on it) and the free plan includes one manual snapshot. For a real clinic, a paid plan with a longer window or scheduled `pg_dump` exports to separate storage would be needed.
