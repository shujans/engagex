// Manage tab ("পরিচালনা") — the user edits groups, session times and AI
// providers himself. Groups and custom providers live in localStorage
// (xcb-groups-v1 / xcb-custom-providers-v1); deleting anything never
// breaks past records: batches keep their group names, schedule checks
// stay stored under the group id, and a generated distribution plan is
// frozen text. Built-in providers (Groq, OpenAI, built-in) are fixed
// and cannot be deleted.

import { useState } from "react";
import { useLang } from "./i18n";
import {
  DEFAULT_NEW_SESSIONS,
  canDeleteGroup,
  groupIdFor,
  hhmmToMin,
  providerIdFor,
  type CustomProvider,
  type Group,
  type GroupKind,
  type GroupSession,
} from "./manageLogic";
import { fmtTime } from "./scheduleLogic";

export type ManageSection = "groups" | "providers";

type GroupDraft = { name: string; kind: GroupKind; sessions: GroupSession[] };

function sessionSummary(sessions: GroupSession[]): string {
  return sessions
    .map((s, i) => `S${i + 1} ${fmtTime(hhmmToMin(s.start))} – ${fmtTime(hhmmToMin(s.end))}`)
    .join(" · ");
}

export function ManageTab({
  groups,
  onGroupsChange,
  customProviders,
  onAddProvider,
  onDeleteProvider,
  section,
  onSectionChange,
  toast,
}: {
  groups: Group[];
  onGroupsChange: (groups: Group[]) => void;
  customProviders: CustomProvider[];
  onAddProvider: (p: CustomProvider, key: string) => void;
  onDeleteProvider: (id: string) => void;
  section: ManageSection;
  onSectionChange: (s: ManageSection) => void;
  toast: (msg: string) => void;
}) {
  const { t, fmt } = useLang();
  const [newName, setNewName] = useState("");
  const [newKind, setNewKind] = useState<GroupKind>("big");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<GroupDraft | null>(null);

  const [provName, setProvName] = useState("");
  const [provBaseUrl, setProvBaseUrl] = useState("https://api.openai.com/v1");
  const [provModel, setProvModel] = useState("");
  const [provKey, setProvKey] = useState("");
  const [showProvKey, setShowProvKey] = useState(false);

  const handleAddGroup = () => {
    const name = newName.trim();
    if (!name) {
      toast(t("common.groupName"));
      return;
    }
    if (groups.some((g) => g.name.toLowerCase() === name.toLowerCase())) {
      toast(t("m.toastDupGroup"));
      return;
    }
    const g: Group = {
      id: groupIdFor(name, groups),
      name,
      kind: newKind,
      sessions: DEFAULT_NEW_SESSIONS.map((s) => ({ ...s })),
    };
    onGroupsChange([...groups, g]);
    setNewName("");
    toast(t("m.toastGroupAdded", { name }));
  };

  const startEdit = (g: Group) => {
    setEditingId(g.id);
    setDraft({
      name: g.name,
      kind: g.kind,
      sessions: g.sessions.map((s) => ({ ...s })),
    });
  };

  const cancelEdit = () => {
    setEditingId(null);
    setDraft(null);
  };

  const saveEdit = () => {
    if (!editingId || !draft) return;
    const name = draft.name.trim();
    if (!name) {
      toast(t("common.groupName"));
      return;
    }
    if (
      groups.some(
        (g) => g.id !== editingId && g.name.toLowerCase() === name.toLowerCase(),
      )
    ) {
      toast(t("m.toastDupGroup"));
      return;
    }
    if (draft.sessions.some((s) => !s.start || !s.end || s.start === s.end)) {
      toast(t("m.toastSessionTimes"));
      return;
    }
    const others = groups.filter((g) => g.id !== editingId);
    const updated: Group = {
      id: groupIdFor(name, others),
      name,
      kind: draft.kind,
      sessions: draft.sessions.map((s) => ({ ...s })),
    };
    onGroupsChange(groups.map((g) => (g.id === editingId ? updated : g)));
    setEditingId(null);
    setDraft(null);
    toast(t("m.toastGroupUpdated"));
  };

  const handleDeleteGroup = (g: Group) => {
    if (!canDeleteGroup(groups)) {
      toast(t("m.toastLastGroup"));
      return;
    }
    if (
      !window.confirm(
        t("m.confirmDeleteGroup", { name: g.name }),
      )
    ) {
      return;
    }
    onGroupsChange(groups.filter((x) => x.id !== g.id));
    toast(t("m.toastGroupDeleted", { name: g.name }));
  };

  const handleAddProvider = () => {
    const name = provName.trim();
    const model = provModel.trim();
    const baseUrl = provBaseUrl.trim().replace(/\/+$/, "");
    if (!name || !model) {
      toast(t("m.toastProviderNameModel"));
      return;
    }
    if (!/^https?:\/\/.+/.test(baseUrl)) {
      toast(t("m.toastBadUrl"));
      return;
    }
    if (customProviders.some((p) => p.name.toLowerCase() === name.toLowerCase())) {
      toast(t("m.toastDupProvider"));
      return;
    }
    const p: CustomProvider = { id: providerIdFor(name, customProviders), name, baseUrl, model };
    onAddProvider(p, provKey.trim());
    setProvName("");
    setProvModel("");
    setProvKey("");
    toast(t("m.toastProviderAdded", { name }));
  };

  const handleDeleteProvider = (p: CustomProvider) => {
    if (
      !window.confirm(t("m.confirmDeleteProvider", { name: p.name }))
    ) {
      return;
    }
    onDeleteProvider(p.id);
    toast(t("m.toastProviderDeleted", { name: p.name }));
  };

  return (
    <>
      <section className="card" aria-labelledby="h-manage">
        <h2 id="h-manage">{t("nav.manage")}</h2>
        <div className="seg" role="group" aria-label={t("m.sectionAria")}>
          <button
            type="button"
            aria-pressed={section === "groups"}
            className={section === "groups" ? "on" : undefined}
            onClick={() => onSectionChange("groups")}
          >
            {t("m.groupsTab")}
          </button>
          <button
            type="button"
            aria-pressed={section === "providers"}
            className={section === "providers" ? "on" : undefined}
            onClick={() => onSectionChange("providers")}
          >
            {t("m.providersTab")}
          </button>
        </div>
      </section>

      {section === "groups" && (
        <>
          <section className="card" aria-labelledby="h-mg-add">
            <h2 id="h-mg-add">{t("m.addGroupTitle")}</h2>
            <label className="flabel" htmlFor="mg-new-name">
              {t("m.groupNameLabel")}
            </label>
            <input
              id="mg-new-name"
              type="text"
              placeholder={t("m.groupNamePlaceholder")}
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
            />
            <label className="flabel" htmlFor="mg-new-kind">
              {t("m.kindLabel")}
            </label>
            <select
              id="mg-new-kind"
              value={newKind}
              onChange={(e) => setNewKind(e.target.value as GroupKind)}
            >
              <option value="big">Big</option>
              <option value="small">Small</option>
            </select>
            <p className="note">
              {t("m.newGroupNote")}
            </p>
            <button className="btn primary" type="button" onClick={handleAddGroup}>
              {t("m.addGroupBtn")}
            </button>
          </section>

          <section className="card" aria-labelledby="h-mg-list">
            <h2 id="h-mg-list">{t("m.groupsTitle", { n: fmt(groups.length) })}</h2>
            <div className="mg-list">
              {groups.map((g) => (
                <article className="mg-group" key={g.id}>
                  {editingId === g.id && draft ? (
                    <>
                      <label className="flabel" htmlFor={"mg-name-" + g.id}>
                        {t("m.groupNameLabel")}
                      </label>
                      <input
                        id={"mg-name-" + g.id}
                        type="text"
                        value={draft.name}
                        onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                      />
                      <label className="flabel" htmlFor={"mg-kind-" + g.id}>
                        {t("m.kindLabel")}
                      </label>
                      <select
                        id={"mg-kind-" + g.id}
                        value={draft.kind}
                        onChange={(e) =>
                          setDraft({ ...draft, kind: e.target.value as GroupKind })
                        }
                      >
                        <option value="big">Big</option>
                        <option value="small">Small</option>
                      </select>
                      <span className="flabel">{t("m.sessionsLabel")}</span>
                      <div className="mg-sessions">
                        {draft.sessions.map((s, i) => (
                          <div className="mg-session" key={i}>
                            <span className="mg-sess-name">S{i + 1}</span>
                            <input
                              type="time"
                              aria-label={t("m.sessionStartAria", { n: fmt(i + 1) })}
                              value={s.start}
                              onChange={(e) =>
                                setDraft({
                                  ...draft,
                                  sessions: draft.sessions.map((x, j) =>
                                    j === i ? { ...x, start: e.target.value } : x,
                                  ),
                                })
                              }
                            />
                            <span aria-hidden="true">–</span>
                            <input
                              type="time"
                              aria-label={t("m.sessionEndAria", { n: fmt(i + 1) })}
                              value={s.end}
                              onChange={(e) =>
                                setDraft({
                                  ...draft,
                                  sessions: draft.sessions.map((x, j) =>
                                    j === i ? { ...x, end: e.target.value } : x,
                                  ),
                                })
                              }
                            />
                            <button
                              type="button"
                              className="mg-x"
                              aria-label={t("m.sessionDeleteAria", { n: fmt(i + 1) })}
                              disabled={draft.sessions.length <= 1}
                              onClick={() =>
                                setDraft({
                                  ...draft,
                                  sessions: draft.sessions.filter((_, j) => j !== i),
                                })
                              }
                            >
                              ×
                            </button>
                          </div>
                        ))}
                      </div>
                      <div className="row" style={{ marginTop: 10 }}>
                        <button
                          type="button"
                          className="btn small"
                          disabled={draft.sessions.length >= 4}
                          onClick={() => {
                            const defaults = DEFAULT_NEW_SESSIONS[draft.sessions.length];
                            if (!defaults) return;
                            setDraft({
                              ...draft,
                              sessions: [...draft.sessions, { ...defaults }],
                            });
                          }}
                        >
                          {t("m.addSession")}
                        </button>
                        <span className="hint" style={{ marginTop: 0 }}>
                          {t("m.sessionsCount", { n: fmt(draft.sessions.length) })}
                        </span>
                      </div>
                      <div className="row" style={{ marginTop: 12 }}>
                        <button className="btn small" type="button" onClick={saveEdit}>
                          {t("common.save")}
                        </button>
                        <button className="btn small ghost" type="button" onClick={cancelEdit}>
                          {t("common.cancel")}
                        </button>
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="mg-group-top">
                        <b>{g.name}</b>
                        <span className={"mg-kind " + g.kind}>
                          {g.kind === "big" ? "Big" : "Small"}
                        </span>
                        <span className="mg-count">{t("m.sessionCount", { n: fmt(g.sessions.length) })}</span>
                      </div>
                      <p className="mg-times">{sessionSummary(g.sessions)}</p>
                      <div className="row">
                        <button
                          className="btn small"
                          type="button"
                          onClick={() => startEdit(g)}
                        >
                          {t("common.edit")}
                        </button>
                        <button
                          className="btn small ghost"
                          type="button"
                          onClick={() => handleDeleteGroup(g)}
                        >
                          {t("common.delete")}
                        </button>
                      </div>
                    </>
                  )}
                </article>
              ))}
            </div>
          </section>
        </>
      )}

      {section === "providers" && (
        <>
          <section className="card" aria-labelledby="h-mg-builtin">
            <h2 id="h-mg-builtin">{t("m.builtinTitle")}</h2>
            <div className="mg-list">
              <div className="mg-prov">
                <b>{t("c.providerGroq")}</b>
                <span className="mg-fixed">{t("m.fixed")}</span>
              </div>
              <div className="mg-prov">
                <b>OpenAI (ChatGPT)</b>
                <span className="mg-fixed">{t("m.fixed")}</span>
              </div>
              <div className="mg-prov">
                <b>{t("c.providerBuiltin")}</b>
                <span className="mg-fixed">{t("m.fixed")}</span>
              </div>
            </div>
            <p className="note">{t("m.builtinNote")}</p>
          </section>

          <section className="card" aria-labelledby="h-mg-addprov">
            <h2 id="h-mg-addprov">{t("m.addProviderTitle")}</h2>
            <label className="flabel" htmlFor="mg-prov-name">
              {t("m.providerName")}
            </label>
            <input
              id="mg-prov-name"
              type="text"
              placeholder={t("m.providerNamePlaceholder")}
              value={provName}
              onChange={(e) => setProvName(e.target.value)}
            />
            <label className="flabel" htmlFor="mg-prov-url">
              {t("m.providerUrl")}
            </label>
            <input
              id="mg-prov-url"
              type="text"
              className="mono"
              placeholder="https://api.openai.com/v1"
              autoComplete="off"
              spellCheck={false}
              value={provBaseUrl}
              onChange={(e) => setProvBaseUrl(e.target.value)}
            />
            <label className="flabel" htmlFor="mg-prov-model">
              {t("m.modelName")}
            </label>
            <input
              id="mg-prov-model"
              type="text"
              className="mono"
              placeholder={t("m.modelPlaceholder")}
              autoComplete="off"
              spellCheck={false}
              value={provModel}
              onChange={(e) => setProvModel(e.target.value)}
            />
            <label className="flabel" htmlFor="mg-prov-key">
              API Key
            </label>
            <div className="keyrow">
              <input
                type={showProvKey ? "text" : "password"}
                id="mg-prov-key"
                className="mono"
                placeholder="sk-..."
                autoComplete="off"
                spellCheck={false}
                value={provKey}
                onChange={(e) => setProvKey(e.target.value)}
              />
              <button
                className="btn small"
                type="button"
                onClick={() => setShowProvKey((s) => !s)}
              >
                {showProvKey ? t("common.hide") : t("common.show")}
              </button>
            </div>
            <p className="note">
              {t("m.keyNote")}
            </p>
            <button className="btn primary" type="button" onClick={handleAddProvider}>
              {t("c.addProvider")}
            </button>
          </section>

          {customProviders.length > 0 && (
            <section className="card" aria-labelledby="h-mg-provlist">
              <h2 id="h-mg-provlist">{t("m.customProvidersTitle", { n: fmt(customProviders.length) })}</h2>
              <div className="mg-list">
                {customProviders.map((p) => (
                  <div className="mg-prov" key={p.id}>
                    <div className="mg-prov-info">
                      <b>{p.name}</b>
                      <span className="mono">{p.model}</span>
                      <span className="mono">{p.baseUrl}</span>
                    </div>
                    <button
                      className="btn small ghost"
                      type="button"
                      onClick={() => handleDeleteProvider(p)}
                    >
                      {t("common.delete")}
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </>
  );
}
