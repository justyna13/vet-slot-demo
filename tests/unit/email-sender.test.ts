import { describe, expect, it } from "vitest";

import { isUndeliverableAddress } from "../../server/email/sender";

describe("isUndeliverableAddress", () => {
  it.each([
    "demo-admin@vetslot.local",
    "anna@clinic.test",
    "x@example.com",
    "x@mail.example.org",
    "x@foo.invalid",
  ])("treats %s as undeliverable", (address) => {
    expect(isUndeliverableAddress(address)).toBe(true);
  });

  it.each(["anna@gmail.com", "x@notexample.com", "x@local.pl"])(
    "sends to %s",
    (address) => {
      expect(isUndeliverableAddress(address)).toBe(false);
    },
  );
});
