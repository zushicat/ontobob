import { useState, type Ref } from "react";
import { useEditor } from "../../app/EditorContext";
import type { EditorDraft } from "../../app/sessionReducer";
import { addClass, renameEntity } from "../../domain/commands";
import { defaultEnv } from "../../domain/ids";
import { EditorPanel } from "./EditorPanel";

type ClassDraft = Extract<EditorDraft, { kind: "class" }>;

export function ClassForm({
  draft,
  drawer = false,
  nameInputRef,
}: {
  draft: ClassDraft;
  drawer?: boolean;
  nameInputRef?: Ref<HTMLInputElement>;
}) {
  const { doc, run, updateSession, requestCloseDraft } = useEditor();
  const editing = draft.id !== undefined;
  const existing = editing
    ? doc.classes.find((record) => record.id === draft.id)
    : undefined;
  const missing = editing && !existing;
  const [name, setName] = useState(existing?.name ?? "");
  const [error, setError] = useState("");

  const touch = () => {
    updateSession({ type: "setDraftDirty", dirty: true });
  };

  const handleSubmit = () => {
    setError("");
    try {
      if (editing && draft.id) {
        run((current) => renameEntity(current, draft.id as string, name));
      } else {
        run((current) =>
          addClass(current, { name, at: draft.at }, defaultEnv),
        );
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not save");
    }
  };

  return (
    <EditorPanel
      title={editing ? `Edit class · ${existing?.name ?? ""}` : "Add class"}
      anchor={draft.anchor}
      onRequestClose={() => {
        void requestCloseDraft();
      }}
      onSubmit={handleSubmit}
      error={missing ? "That item no longer exists." : error}
      hideSubmit={missing}
      embedded={drawer}
    >
      <label>
        Name
        <input
          ref={nameInputRef}
          autoFocus={!drawer}
          value={name}
          placeholder="Person"
          onChange={(event) => {
            setName(event.target.value);
            setError("");
            touch();
          }}
        />
      </label>
    </EditorPanel>
  );
}
