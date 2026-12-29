import { useState } from "react";
import { useEditor } from "../../app/EditorContext";
import type { EditorDraft } from "../../app/sessionReducer";
import { renameDocument } from "../../domain/commands";
import { EditorPanel } from "./EditorPanel";

type GraphNameDraft = Extract<EditorDraft, { kind: "graphName" }>;

export function GraphNameForm({ draft }: { draft: GraphNameDraft }) {
  const { doc, run, updateSession, requestCloseDraft } = useEditor();
  const [name, setName] = useState(doc.name);
  const [error, setError] = useState("");

  const touch = () => {
    updateSession({ type: "setDraftDirty", dirty: true });
  };

  const handleSubmit = () => {
    setError("");
    try {
      run((current) => renameDocument(current, name));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not save");
    }
  };

  return (
    <EditorPanel
      title="Rename graph"
      anchor={draft.anchor}
      onRequestClose={() => {
        void requestCloseDraft();
      }}
      onSubmit={handleSubmit}
      error={error}
    >
      <label>
        Name
        <input
          autoFocus
          value={name}
          placeholder="Untitled"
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
