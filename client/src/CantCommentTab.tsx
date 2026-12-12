import { useState } from "react";
import {
  cantCommentCopyText,
  groupCantCommentEntries,
  type CantCommentEntry,
} from "./cantCommentLogic";
import { useLang } from "./i18n";

/** "12 Dec" in Asia/Dhaka. Digits are localized by the caller's fmt(). */
function dhakaDate(at: number): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Dhaka",
    day: "numeric",
    month: "short",
  }).format(new Date(at));
}

/** "10:41 PM" in Asia/Dhaka, 12-hour clock — the app's session-time
    style (see SkippedLinksList). Digits localized by fmt(). */
function dhakaTime12(at: number): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Dhaka",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(new Date(at));
}

/** The "Can't Comment" tab: links whose posts would not accept a
    comment yet, stored from the comment cards and grouped by the
    group each link came from. Every link opens its post on X, can
    be copied on its own, per group, or all at once, and stays here
    until the user removes it by hand — no session-end auto-remove,
    because retrying later is the whole point. */
export function CantCommentTab({
  entries,
  copyText,
  onRemove,
}: {
  entries: CantCommentEntry[];
  copyText: (text: string, okMsg?: string) => Promise<void>;
  onRemove: (url: string) => void;
}) {
  const { t, fmt } = useLang();
  // Per-row copied feedback only, same pattern as the skipped list:
  // it does not need to persist across reloads.
  const [copiedUrls, setCopiedUrls] = useState<Set<string>>(new Set());

  const sections = groupCantCommentEntries(entries);

  const copyRow = async (url: string) => {
    await copyText(url, t("common.skippedCopied"));
    setCopiedUrls((prev) => new Set(prev).add(url));
  };
  const copyEntries = async (list: CantCommentEntry[]) => {
    await copyText(
      cantCommentCopyText(list),
      t("cc.copiedAll", { n: fmt(list.length) }),
    );
  };

  return (
    <section className="card" aria-label={t("nav.cantComment")}>
      <h2>
        {t("nav.cantComment")}
        {entries.length > 0 ? ` (${fmt(entries.length)})` : ""}
      </h2>
      <p className="sub">{t("cc.sub")}</p>
      {entries.length === 0 ? (
        <div className="empty">
          <b>{t("cc.emptyTitle")}</b>
          {t("cc.empty")}
        </div>
      ) : (
        <>
          <div className="cc-copy-all-row">
            <button
              className="btn small"
              type="button"
              onClick={() => void copyEntries(entries)}
            >
              {t("cc.copyAll")}
            </button>
          </div>
          {sections.map((section) => (
            <div className="cc-group" key={section.group ?? "__direct__"}>
              <div className="cc-group-head">
                <h3>
                  {section.group ?? t("cc.directPaste")} ({fmt(section.entries.length)})
                </h3>
                <button
                  className="btn small ghost"
                  type="button"
                  onClick={() => void copyEntries(section.entries)}
                >
                  {t("cc.copyAll")}
                </button>
              </div>
              {section.entries.map((e) => (
                <div className="cc-row" key={e.url}>
                  <div className="cc-row-main">
                    <a href={e.url} target="_blank" rel="noreferrer" title={e.url}>
                      {e.url}
                    </a>
                    <span className="cc-meta">
                      {e.session} · {fmt(dhakaDate(e.at))} · {fmt(dhakaTime12(e.at))}
                    </span>
                  </div>
                  <button
                    className={
                      "btn small" + (copiedUrls.has(e.url) ? " link-copied" : " link-copy")
                    }
                    type="button"
                    onClick={() => void copyRow(e.url)}
                  >
                    {copiedUrls.has(e.url) ? t("rc.linkCopied") : t("rc.copyLink")}
                  </button>
                  <button
                    className="btn small cc-remove"
                    type="button"
                    onClick={() => onRemove(e.url)}
                  >
                    {t("cc.remove")}
                  </button>
                </div>
              ))}
            </div>
          ))}
        </>
      )}
    </section>
  );
}
