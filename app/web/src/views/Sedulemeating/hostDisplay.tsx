"use client";
import React from "react";
import { hostInitials, type BookingHost } from "@/src/lib/bookingWindow";

/* Everything shown about the host — name, title, photo — comes from the API
   (Admin → Booking Hosts). Nothing about any particular person is written
   into the page. */

/**
 * A host's portrait, or their initials in the same round frame when no photo
 * was uploaded. Before the host has loaded (or if it couldn't be), the frame
 * stays empty rather than showing a guess. Sized by the wrapping class
 * (`schedule-host-portrait-wrap` on the host card).
 */
export function HostAvatar({
  host,
  className = "schedule-host-portrait",
}: {
  host: Pick<BookingHost, "name" | "photo"> | null | undefined;
  className?: string;
}) {
  if (!host?.name) return null;
  if (host.photo) {
    return (
      <img src={host.photo} alt={host.name} className={className} loading="lazy" decoding="async" />
    );
  }
  return (
    <span className="schedule-host-initials" aria-label={host.name} role="img">
      {hostInitials(host.name)}
    </span>
  );
}

/**
 * The "with <Name>, <Title>" line under the meeting name. Renders the same
 * paragraph either way, so the card keeps its height while the host loads.
 */
export function HostLine({ host }: { host: Pick<BookingHost, "name" | "title"> | null | undefined }) {
  return (
    <p className="schedule-host-line">
      {host?.name ? (
        <>
          with <strong>{host.name}</strong>
          {host.title ? `, ${host.title}` : ""}
        </>
      ) : (
        " "
      )}
    </p>
  );
}
