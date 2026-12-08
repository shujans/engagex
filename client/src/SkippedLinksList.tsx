import { useState } from "react";
import type { LastSend } from "./analyzerLogic";
import { useLang } from "./i18n";

/** The skipped links of the last "Send to Comments", shown separately
    under the skipped note so the user can check whether each one was
    really engaged: every row opens its post on X, and each row (plus
    the whole list) can be copied. Display-only — it never changes the
    queue, the skip logic, or any Done state. Shown only when the last
    send actually skipped links; a record saved before skippedUrls
    existed shows nothing until the next send replaces it. Collapsed
    by default (header + count + Show/Hide toggle only) so a long list
    does not eat the screen; expanding shows the rows and Copy all. */
export function SkippedLinksList({
  lastSend,
  copyText,
}: {
  lastSend: LastSend | null;
  copyText: (text: string, okMsg?: string) => Promise<void>;
}) {
  const { t, fmt } = useLang();
  // Per-row copied feedback only: the list itself is replaced on the
  // next send, so this does not need to persist.
  const [copiedIdx, setCopiedIdx] = useState<Set<number>>(new Set());
  // Collapsed by default: 37 rows take a whole screen, so only the
  // header (title + count + toggle) shows until the user opens it.
  const [open, setOpen] = useState(false);

  if (!lastSend || lastSend.skipped <= 0 || lastSend.skippedUrls.length === 0) {
    return null;
  }
  const urls = lastSend.skippedUrls;

  const copyRow = async (url: string, i: number) => {
    await copyText(url, t("common.skippedCopied"));
    setCopiedIdx((prev) => new Set(prev).add(i));
  };
  const copyAll = async () => {
    await copyText(
      urls.join("\n"),
      t("common.skippedCopiedAll", { n: fmt(urls.length) }),
    );
  };

  return (
    <div className={"skipped-list" + (open ? " open" : "")}>
      <div className="skipped-list-head">
        <b>
          {t("common.skippedLinksTitle")} ({fmt(urls.length)})
        </b>
        <button
          className="btn small ghost"
          type="button"
          onClick={() => setOpen((prev) => !prev)}
          aria-expanded={open}
        >
          <span className="skipped-chev" aria-hidden="true">
            ▸
          </span>
          {open ? t("common.skippedHide") : t("common.skippedShow")}
        </button>
      </div>
      {open && (
        <>
          <div className="skipped-copy-all-row">
            <button className="btn small ghost" type="button" onClick={copyAll}>
              {t("common.copyAllSkipped")}
            </button>
          </div>
          {urls.map((url, i) => (
            <div className="skipped-row" key={`${i}:${url}`}>
              <a href={url} target="_blank" rel="noreferrer" title={url}>
                {url}
              </a>
              <button
                className={
                  "btn small" + (copiedIdx.has(i) ? " link-copied" : " link-copy")
                }
                type="button"
                onClick={() => void copyRow(url, i)}
              >
                {copiedIdx.has(i) ? t("rc.linkCopied") : t("rc.copyLink")}
              </button>
            </div>
          ))}
        </>
      )}
    </div>
  );
}
