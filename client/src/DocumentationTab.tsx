// Documentation tab — simple step-by-step guide. All text comes from
// the i18n dictionary, translated into all 6 languages.

import { useLang, type LangKey } from "./i18n";

type DocSection = {
  id: string;
  headingId: string;
  title: LangKey;
  intro?: LangKey[];
  steps?: LangKey[];
  paras?: LangKey[];
  tab: "comments" | "analyzer" | "schedule" | "manage";
  button: LangKey;
};

const SECTIONS: DocSection[] = [
  {
    id: "comments",
    headingId: "h-doc-comments",
    title: "nav.comments",
    steps: ["d.commentsS1", "d.commentsS2", "d.commentsS3", "d.commentsS4"],
    paras: ["d.commentsP1", "d.commentsP2"],
    tab: "comments",
    button: "d.commentsBtn",
  },
  {
    id: "analyzer",
    headingId: "h-doc-analyzer",
    title: "nav.analyzer",
    steps: ["d.analyzerS1", "d.analyzerS2", "d.analyzerS3", "d.analyzerS4", "d.analyzerS5"],
    paras: ["d.analyzerP1", "d.analyzerP2"],
    tab: "analyzer",
    button: "d.analyzerBtn",
  },
  {
    id: "schedule",
    headingId: "h-doc-schedule",
    title: "nav.schedule",
    paras: ["d.scheduleP1", "d.scheduleP2", "d.scheduleP3", "d.scheduleP4"],
    tab: "schedule",
    button: "d.scheduleBtn",
  },
  {
    id: "manage",
    headingId: "h-doc-manage",
    title: "nav.manage",
    intro: ["d.manageP1"],
    steps: ["d.manageS1", "d.manageS2", "d.manageS3", "d.manageS4", "d.manageS5"],
    paras: ["d.manageP2"],
    tab: "manage",
    button: "d.manageBtn",
  },
];

export function DocumentationTab({
  onGoToTab,
}: {
  onGoToTab: (t: "comments" | "analyzer" | "schedule" | "manage") => void;
}) {
  const { t } = useLang();
  return (
    <>
      <section className="card doc" aria-labelledby="h-doc-intro">
        <h2 id="h-doc-intro">{t("d.introTitle")}</h2>
        <p className="sub">{t("d.introSub")}</p>
        <p>{t("d.introP1")}</p>
        <p>{t("d.introP2")}</p>
      </section>

      {SECTIONS.map((s) => (
        <section className="card doc" key={s.id} aria-labelledby={s.headingId}>
          <h2 id={s.headingId}>{t(s.title)}</h2>
          {s.intro &&
            s.intro.map((k) => <p key={k}>{t(k)}</p>)}
          {s.steps && (
            <ol>
              {s.steps.map((k) => (
                <li key={k}>{t(k)}</li>
              ))}
            </ol>
          )}
          {s.paras &&
            s.paras.map((k) => <p key={k}>{t(k)}</p>)}
          <button className="btn small" type="button" onClick={() => onGoToTab(s.tab)}>
            {t(s.button)} →
          </button>
        </section>
      ))}

      <section className="card doc" aria-labelledby="h-doc-notes">
        <h2 id="h-doc-notes">{t("d.notesTitle")}</h2>
        <ul>
          <li>{t("d.notesL1")}</li>
          <li>{t("d.notesL2")}</li>
          <li>{t("d.notesL3")}</li>
          <li>{t("m.keyNote")}</li>
          <li>{t("d.notesL5")}</li>
        </ul>
      </section>
    </>
  );
}
