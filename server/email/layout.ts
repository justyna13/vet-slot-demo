/**
 * One layout for every e-mail: a short HTML message with inline styles
 * (mail clients ignore stylesheets) and the same content as plain text.
 * All values are escaped here; callers pass plain strings.
 */
import { getServerEnv } from "../../lib/env";

export type EmailAction = { label: string; url: string };

export type EmailContent = {
  /** Shown as the inbox preview line; defaults to the first paragraph. */
  preheader?: string;
  heading: string;
  paragraphs: string[];
  action?: EmailAction;
  /** A highlighted box below the action, e.g. how to activate the account. */
  notice?: { title: string; text: string; action?: EmailAction };
  /** Small print at the bottom. */
  footer: string;
  /** "If the button does not work, open: …" for the main action. */
  fallbackLabel?: string;
};

export function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

/** Absolute URL of an app path, e.g. `/account/appointments`. */
export function appUrl(path: `/${string}`) {
  const base = getServerEnv().BETTER_AUTH_URL ?? "http://localhost:3000";
  return new URL(path, base).toString();
}

const COLORS = {
  text: "#1f2933",
  muted: "#5f6b7a",
  primary: "#0f6e5c",
  border: "#dfe3e8",
  noticeBg: "#f3f7f6",
  page: "#f5f6f8",
};

function button(action: EmailAction) {
  return `<a href="${escapeHtml(action.url)}" style="display:inline-block;background:${COLORS.primary};color:#ffffff;text-decoration:none;font-weight:600;padding:12px 20px;border-radius:6px">${escapeHtml(action.label)}</a>`;
}

export function renderEmail(
  content: EmailContent,
  locale: string,
): { html: string; text: string } {
  const paragraphs = content.paragraphs
    .map(
      (p) => `<p style="margin:0 0 16px;line-height:1.5">${escapeHtml(p)}</p>`,
    )
    .join("");
  const action = content.action
    ? `<p style="margin:24px 0">${button(content.action)}</p>${
        content.fallbackLabel
          ? `<p style="margin:0 0 16px;font-size:13px;color:${COLORS.muted};line-height:1.5">${escapeHtml(content.fallbackLabel)}<br><a href="${escapeHtml(content.action.url)}" style="color:${COLORS.primary};word-break:break-all">${escapeHtml(content.action.url)}</a></p>`
          : ""
      }`
    : "";
  const notice = content.notice
    ? `<div style="margin:24px 0;padding:16px;background:${COLORS.noticeBg};border:1px solid ${COLORS.border};border-radius:6px"><p style="margin:0 0 8px;font-weight:600">${escapeHtml(content.notice.title)}</p><p style="margin:0;line-height:1.5">${escapeHtml(content.notice.text)}</p>${
        content.notice.action
          ? `<p style="margin:12px 0 0"><a href="${escapeHtml(content.notice.action.url)}" style="color:${COLORS.primary};font-weight:600">${escapeHtml(content.notice.action.label)}</a></p>`
          : ""
      }</div>`
    : "";
  const preheader = content.preheader ?? content.paragraphs[0] ?? "";

  const html = `<!DOCTYPE html>
<html lang="${escapeHtml(locale)}">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(content.heading)}</title></head>
<body style="margin:0;padding:0;background:${COLORS.page}">
<div style="display:none;max-height:0;overflow:hidden">${escapeHtml(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${COLORS.page}"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border:1px solid ${COLORS.border};border-radius:8px">
<tr><td style="padding:32px;font-family:Arial,Helvetica,sans-serif;font-size:16px;color:${COLORS.text}">
<h1 style="margin:0 0 20px;font-size:22px;line-height:1.3">${escapeHtml(content.heading)}</h1>
${paragraphs}${action}${notice}
</td></tr></table>
<p style="max-width:560px;margin:16px auto 0;font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:1.5;color:${COLORS.muted}">${escapeHtml(content.footer)}</p>
</td></tr></table>
</body>
</html>`;

  const text = [
    content.heading,
    "",
    ...content.paragraphs.flatMap((p) => [p, ""]),
    ...(content.action
      ? [`${content.action.label}: ${content.action.url}`, ""]
      : []),
    ...(content.notice
      ? [
          content.notice.title,
          content.notice.text,
          ...(content.notice.action
            ? [`${content.notice.action.label}: ${content.notice.action.url}`]
            : []),
          "",
        ]
      : []),
    "--",
    content.footer,
  ].join("\n");

  return { html, text };
}
