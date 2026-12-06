import { describe, expect, it } from "vitest";

import { createAuthEmail } from "../../server/email/sender";
import { renderReminder } from "../../server/reminders/templates";

const base = {
  to: "owner@example.test",
  clinicName: "Klinika <Test>",
  timezone: "Europe/Warsaw",
};

describe("renderReminder", () => {
  it("formats the visit time in the clinic time zone", () => {
    const message = renderReminder(
      {
        ...base,
        kind: "appointment_day_before",
        at: new Date("2030-07-02T07:30:00Z"),
      },
      "pl",
    );
    expect(message.to).toBe("owner@example.test");
    expect(message.subject).toBe(
      "Przypomnienie o jutrzejszej wizycie – Klinika <Test>",
    );
    expect(message.text).toContain("wtorek, 2 lipca 2030");
    expect(message.text).toContain("godz. 09:30");
  });

  it("escapes HTML", () => {
    const message = renderReminder(
      {
        ...base,
        kind: "booking_confirmation",
        at: new Date("2030-01-15T08:00:00Z"),
      },
      "pl",
    );
    expect(message.html).toContain("Klinika &lt;Test&gt;");
    expect(message.html).not.toContain("<Test>");
  });

  it("keeps the calendar date of a vaccination due date", () => {
    const message = renderReminder(
      {
        ...base,
        kind: "vaccination_due",
        at: new Date("2030-03-01T00:00:00Z"),
      },
      "en",
    );
    expect(message.subject).toBe("Vaccination due soon – Klinika <Test>");
    expect(message.text).toContain("1 March 2030");
  });

  it.each([
    "booking_confirmation",
    "appointment_day_before",
    "reschedule",
    "cancellation",
    "vaccination_due",
  ] as const)("renders %s in both locales without placeholders", (kind) => {
    for (const locale of ["pl", "en"] as const) {
      const message = renderReminder(
        { ...base, kind, at: new Date("2030-01-15T08:00:00Z") },
        locale,
      );
      expect(message.subject + message.text).not.toMatch(/\{\w+\}/);
    }
  });

  it("links to the visits, or explains activation for staff-created accounts", () => {
    const at = new Date("2030-01-15T08:00:00Z");
    const regular = renderReminder(
      { ...base, kind: "booking_confirmation", at },
      "pl",
    );
    expect(regular.html).toContain("/account/appointments");
    expect(regular.text).toContain("Zobacz moje wizyty: http");

    const pending = renderReminder(
      { ...base, kind: "booking_confirmation", at, activationPending: true },
      "pl",
    );
    expect(pending.html).toContain("/forgot-password");
    expect(pending.html).not.toContain("/account/appointments");
    expect(pending.text).toContain("Aktywuj swoje konto");
  });
});

describe("createAuthEmail", () => {
  it("puts the link in the button and in the plain text", () => {
    const url = "http://localhost:3000/reset-password/abc?callbackURL=/a&b=1";
    const email = createAuthEmail("resetPassword", url);
    expect(email.html).toContain(
      'href="http://localhost:3000/reset-password/abc?callbackURL=/a&amp;b=1"',
    );
    expect(email.text).toContain(url);
  });
});
